from __future__ import annotations

import asyncio
import re
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from ..scoring import compute_club_scores, is_submission_verified
from ..storage import MemoryCache
from .data_repository import DataRepository


PLATFORM_SORT_FIELDS = {
    "leetcode": ("leetcodeRating", "leetcodeSolved"),
    "codeforces": ("codeforcesRating", "codeforcesSolved"),
    "codechef": ("codechefRating", "codechefSolved"),
}

_YEAR_ALIASES = {
    "1": "1st",
    "1st": "1st",
    "1st year": "1st",
    "first": "1st",
    "first year": "1st",
    "fe": "1st",
    "fy": "1st",
    "2": "2nd",
    "2nd": "2nd",
    "2nd year": "2nd",
    "second": "2nd",
    "second year": "2nd",
    "se": "2nd",
    "sy": "2nd",
    "3": "3rd",
    "3rd": "3rd",
    "3rd year": "3rd",
    "third": "3rd",
    "third year": "3rd",
    "te": "3rd",
    "ty": "3rd",
    "4": "4th",
    "4th": "4th",
    "4th year": "4th",
    "fourth": "4th",
    "fourth year": "4th",
    "be": "4th",
}

_YEAR_LABELS = ("1st", "2nd", "3rd", "4th")
_YEAR_WORDS = (
    ("1st", ("1st", "first")),
    ("2nd", ("2nd", "second")),
    ("3rd", ("3rd", "third")),
    ("4th", ("4th", "fourth")),
)
# Mentees are 1st years unless their profile says otherwise, so one whose
# year cannot be worked out still shows on the 1st-year leaderboard.
MENTEE_DEFAULT_YEAR = "1st"
_ID_PREFIXES = {"fy-": "1st", "sy-": "2nd", "ty-": "3rd"}
_JOIN_YEAR_RE = re.compile(r"^(20[1-3]\d)\b")
_ENROLLMENT_YEAR_RE = re.compile(r"^[A-Z]{2}(\d{2})[A-Z]{2,6}\d{3}$")
# The academic year starts on 1 July: a student who joined in 2026 is in
# 1st year until 30 June 2027 and in 2nd year from 1 July 2027.
_ACADEMIC_YEAR_START_MONTH = 7


def _year_from_joining(joined: int, today: date) -> Optional[str]:
    n = today.year - joined + (1 if today.month >= _ACADEMIC_YEAR_START_MONTH else 0)
    if 1 <= n <= len(_YEAR_LABELS):
        return _YEAR_LABELS[n - 1]
    return None


def year_of_study(
    academic_year: Any,
    member_id: str = "",
    enrollment_id: Optional[str] = None,
    today: Optional[date] = None,
    year: Optional[str] = None,
) -> Optional[str]:
    """Return "1st".."4th" for a user, or None when it cannot be told.

    Uses the explicit profile ``year`` ("1st".."4th") when present; otherwise
    falls back to ``academicYear``, Enrollment ID (BT25CSE027 -> joined 2025),
    or demo id prefixes such as "fy-001".
    """
    today = today or datetime.now(timezone.utc).date()
    explicit = str(year or "").strip().lower()
    if explicit:
        if explicit in _YEAR_ALIASES:
            return _YEAR_ALIASES[explicit]
        for label, words in _YEAR_WORDS:
            if any(w in explicit for w in words):
                return label
    raw = str(academic_year or "").strip().lower()
    if raw in _YEAR_ALIASES:
        return _YEAR_ALIASES[raw]
    for label, words in _YEAR_WORDS:
        if any(w in raw for w in words):
            return label
    joined = _JOIN_YEAR_RE.match(raw)
    if joined:
        return _year_from_joining(int(joined.group(1)), today)
    enrolled = _ENROLLMENT_YEAR_RE.match(str(enrollment_id or "").strip().upper())
    if enrolled:
        return _year_from_joining(2000 + int(enrolled.group(1)), today)
    for prefix, label in _ID_PREFIXES.items():
        if member_id.startswith(prefix):
            return label
    return None


def resolve_leaderboard_year(user: Dict[str, Any]) -> Optional[str]:
    """Year of study for a leaderboard row, or None when it cannot be told.

    Pure Mentor/Core records keep the session ("2026") in academicYear, not a
    joining year, so only the profile year or Enrollment ID place them, and a
    mentor is never a 1st year; unknown staff show on Core's "All" view only.
    Member rows (including promoted student staff flagged ``alsoMember``)
    default to the mentee year so they always appear on a year board."""
    if user.get("role") in ("mentor", "core") and not user.get("alsoMember"):
        resolved = year_of_study(
            None, "", user.get("enrollmentId"), year=user.get("year")
        )
        if user.get("role") == "mentor" and resolved == "1st":
            return None
        return resolved
    return year_of_study(
        user.get("academicYear"),
        user.get("id", ""),
        user.get("enrollmentId"),
        year=user.get("year"),
    ) or MENTEE_DEFAULT_YEAR


def normalize_year_filter(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    cleaned = raw.strip().lower()
    if cleaned in ("", "all", "all years"):
        return None
    return _YEAR_ALIASES.get(cleaned)


def _to_utc_date_str(raw: Any) -> Optional[str]:
    if raw is None or raw == "":
        return None
    if isinstance(raw, (int, float)):
        if raw <= 0:
            return None
        sec = raw / 1000.0 if raw > 1e12 else float(raw)
        try:
            return datetime.fromtimestamp(sec, tz=timezone.utc).strftime("%Y-%m-%d")
        except (OSError, OverflowError, ValueError):
            return None
    s = str(raw).strip()
    if not s:
        return None
    if s.isdigit():
        n = int(s)
        if n <= 0:
            return None
        sec = n / 1000.0 if n > 1e12 else float(n)
        try:
            return datetime.fromtimestamp(sec, tz=timezone.utc).strftime("%Y-%m-%d")
        except (OSError, OverflowError, ValueError):
            return None
    if len(s) >= 10 and s[4:5] == "-" and s[7:8] == "-":
        return s[:10]
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(timezone.utc).strftime("%Y-%m-%d")
    except ValueError:
        return None


def _compute_overall_streak(
    profile: Optional[Dict[str, Any]],
    submissions: List[Dict[str, Any]],
    fallback_streak: int = 0,
) -> int:
    """Computes consecutive active days across LC, CF, CC, and POTD submissions."""
    prof = profile or {}
    active_dates = set()

    for key, recent_field in (
        ("leetcode", "recentSubmissions"),
        ("codeforces", "recentAccepted"),
        ("codechef", "recentAccepted"),
    ):
        pdata = prof.get(key) or {}
        for d, count in (pdata.get("submissionCalendar") or {}).items():
            if int(count or 0) > 0:
                parsed = _to_utc_date_str(d)
                if parsed:
                    active_dates.add(parsed)
        for d, entries in (pdata.get("solvedByDate") or {}).items():
            if entries:
                parsed = _to_utc_date_str(d)
                if parsed:
                    active_dates.add(parsed)
        for item in pdata.get(recent_field) or []:
            parsed = _to_utc_date_str(item.get("timestamp"))
            if parsed:
                active_dates.add(parsed)

    for s in submissions:
        if s.get("status") in ("Rejected", "Not Started"):
            continue
        parsed = _to_utc_date_str(s.get("submittedAt") or s.get("date"))
        if parsed:
            active_dates.add(parsed)

    if not active_dates:
        return int(fallback_streak or 0)

    today = datetime.now(timezone.utc).date()
    cursor = today if today.strftime("%Y-%m-%d") in active_dates else (today - timedelta(days=1))
    streak = 0
    while cursor.strftime("%Y-%m-%d") in active_dates:
        streak += 1
        cursor -= timedelta(days=1)
    return max(streak, int(fallback_streak or 0)) if streak == 0 and not active_dates else streak


def _compute_potd_streak(
    submissions: List[Dict[str, Any]],
    potd_history: List[Dict[str, Any]],
) -> int:
    solved_subs = [
        s for s in submissions if is_submission_verified(s) or s.get("status") == "Late"
    ]
    if not solved_subs:
        return 0

    solved_ids = {str(s["potdId"]) for s in solved_subs if s.get("potdId")}
    solved_dates = {str(s["date"])[:10] for s in solved_subs if s.get("date")}

    published = sorted(
        (p for p in potd_history if p.get("status") == "published"),
        key=lambda p: (str(p.get("date", "")), str(p.get("id", ""))),
        reverse=True,
    )
    if published:
        ist_now = datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)
        today_ist = ist_now.strftime("%Y-%m-%d")
        yesterday_ist = (ist_now - timedelta(days=1)).strftime("%Y-%m-%d")

        # Skip leading unsolved POTDs whose deadline hasn't expired yet (today IST,
        # future-dated entries, or yesterday IST before the 3:00 AM IST cutoff).
        start_idx = 0
        while start_idx < len(published):
            entry = published[start_idx]
            entry_id = str(entry.get("id") or "")
            entry_date = str(entry.get("date") or "")[:10]
            entry_solved = entry_id in solved_ids or entry_date in solved_dates
            if entry_solved:
                break
            if entry_date >= today_ist or (ist_now.hour < 3 and entry_date == yesterday_ist):
                start_idx += 1
            else:
                break

        streak = 0
        for p in published[start_idx:]:
            pid = str(p.get("id") or "")
            pdate = str(p.get("date") or "")[:10]
            if pid in solved_ids or pdate in solved_dates:
                streak += 1
            else:
                break
        return streak

    # Fallback when no published POTD history is present: count consecutive submission days.
    parsed_dates = sorted(
        {datetime.strptime(d, "%Y-%m-%d").date() for d in solved_dates if len(d) == 10},
        reverse=True,
    )
    if not parsed_dates:
        return 0
    streak = 1
    for prev_day, next_day in zip(parsed_dates, parsed_dates[1:]):
        if (prev_day - next_day) == timedelta(days=1):
            streak += 1
        else:
            break
    return streak


class LeaderboardService:
    def __init__(
        self,
        repo: DataRepository,
        *,
        redis_client: Optional[Any] = None,
        enable_cache: bool = True,
        cache_ttl_seconds: int = 60,
        l1_ttl_ms: int = 15_000,
    ) -> None:
        self.repo = repo
        self.redis = redis_client
        self.enable_cache = enable_cache
        self.cache_ttl_seconds = cache_ttl_seconds
        self._l1_cache = MemoryCache(l1_ttl_ms if enable_cache else 0)

    @property
    def _cache_active(self) -> bool:
        return bool(self.enable_cache and self.redis is not None and self.redis.enabled)

    async def _get_or_init_version(self) -> str:
        ver_key = self.redis.key("lb", "ver")
        ver = await self.redis.get(ver_key)
        if ver:
            return ver
        ver = uuid.uuid4().hex[:10]
        await self.redis.set(ver_key, ver, ex=3600)
        return ver

    async def invalidate(self) -> None:
        self._l1_cache.clear()
        if self.redis is not None and self.redis.enabled:
            await self.redis.unlink([self.redis.key("lb", "ver")])

    async def get_leaderboard(
        self,
        lb_type: str = "acm-overall",
        mentor_id_filter: Optional[str] = None,
        sort_by: str = "rating",
        year_filter: Optional[str] = None,
        include_mentees_of: Optional[str] = None,
        years: Optional[Any] = None,
    ) -> Dict[str, Any]:
        """years: years of study to keep ("1st", "2nd", ...); year_filter is a
        single year in any spelling. Neither means everyone.
        include_mentees_of: a mentor id whose mentees are kept whatever their year."""
        if years:
            year_set = sorted({y for y in (normalize_year_filter(v) for v in years) if y})
        else:
            single = normalize_year_filter(year_filter)
            year_set = [single] if single else []
        normalized_year = year_set[0] if len(year_set) == 1 else None
        platform_sort = "solved" if sort_by == "solved" else "rating"
        cache_suffix = (
            f"{lb_type}:{mentor_id_filter or 'all'}:{platform_sort}:"
            f"{'+'.join(year_set) or 'all'}:{include_mentees_of or '-'}"
        )
        ver: Optional[str] = None
        l1_key: Optional[str] = None
        redis_key: Optional[str] = None

        if self._cache_active:
            ver = await self._get_or_init_version()
            l1_key = f"lb:{ver}:{cache_suffix}"
            l1_hit = self._l1_cache.get(l1_key)
            if l1_hit is not None:
                return l1_hit
            redis_key = self.redis.key("lb", ver, cache_suffix)
            l2_hit = await self.redis.get_json(redis_key)
            if isinstance(l2_hit, dict) and "entries" in l2_hit:
                self._l1_cache.set(l1_key, l2_hit)
                return l2_hit
        (
            members,
            mentors,
            potd_history,
            settings,
            profiles_map,
            subs_map,
            snaps_map,
        ) = await asyncio.gather(
            self.repo.get_ranked_users(),
            self.repo.get_mentors(),
            self.repo.get_potd_history(),
            self.repo.get_platform_settings(),
            self.repo.get_all_cp_profiles_map(),
            self.repo.get_all_submissions_by_member(),
            self.repo.get_all_snapshots_by_member(),
        )

        active_members = [m for m in members if m.get("status") == "active"]
        mentor_map = {m["id"]: m["name"] for m in mentors}
        published_count = sum(1 for p in potd_history if p.get("status") == "published")

        # Resolve each row's year once: it drives both the year filter and the
        # scoring rule that restricts the POTD component to 1st-year rows.
        year_by_user = {user["id"]: resolve_leaderboard_year(user) for user in active_members}
        score_inputs = [
            {
                "user": user,
                "yearOfStudy": year_by_user[user["id"]],
                "profile": profiles_map.get(user["id"]),
                "submissions": subs_map.get(user["id"], []),
                "snapshots": snaps_map.get(user["id"], []),
                "totalPublishedPotds": published_count,
            }
            for user in active_members
        ]
        computed = compute_club_scores(score_inputs, settings.get("scoringWeights"))

        entries: List[Dict[str, Any]] = []
        for item in score_inputs:
            user = item["user"]
            s = computed[user["id"]]
            prof = item["profile"] or {}
            lc = prof.get("leetcode") or {}
            cf = prof.get("codeforces") or {}
            cc = prof.get("codechef") or {}
            mentor_id = user.get("mentorId")
            resolved_year = year_by_user[user["id"]]
            entries.append(
                {
                    "rank": 0,
                    "memberId": user["id"],
                    "name": user["name"],
                    "role": user.get("role") or "member",
                    "branch": user.get("branch"),
                    "academicYear": user.get("academicYear"),
                    "year": resolved_year,
                    "yearOfStudy": resolved_year,
                    "mentorId": mentor_id,
                    "mentorName": mentor_map.get(mentor_id) if mentor_id else None,
                    "acmScore": s["acmScore"],
                    "components": {"P": s["P"], "C": s["C"], "D": s["D"], "A": s["A"]},
                    "bestRating": s["bestRating"],
                    "totalSolved": s["totalSolved"],
                    "weightedSolved": s["weightedSolved"],
                    "leetcodeRating": lc.get("contestRating"),
                    "leetcodeSolved": lc.get("totalSolved") or 0,
                    "leetcodeHandle": lc.get("username"),
                    "leetcodeEasy": lc.get("easySolved") or 0,
                    "leetcodeMedium": lc.get("mediumSolved") or 0,
                    "leetcodeHard": lc.get("hardSolved") or 0,
                    "leetcodeContests": lc.get("contestsAttended") or 0,
                    "codeforcesRating": cf.get("rating"),
                    "codeforcesSolved": cf.get("solvedCount") or 0,
                    "codeforcesHandle": cf.get("handle"),
                    "codeforcesMaxRating": cf.get("maxRating"),
                    "codeforcesRank": cf.get("rank"),
                    "codechefRating": cc.get("rating"),
                    "codechefSolved": cc.get("solvedCount") or 0,
                    "codechefHandle": cc.get("username"),
                    "codechefHighestRating": cc.get("highestRating"),
                    "codechefStars": cc.get("stars"),
                    "potdsVerified": s["potdsVerified"],
                    "potdStreak": _compute_potd_streak(
                        item.get("submissions") or [], potd_history
                    ),
                    "overallStreak": _compute_overall_streak(
                        prof, item.get("submissions") or [], s["currentStreak"]
                    ),
                    "currentStreak": s["currentStreak"],
                    "improvementDelta": s["improvementDelta"],
                }
            )

        if mentor_id_filter:
            entries = [e for e in entries if e.get("mentorId") == mentor_id_filter]

        if year_set:
            entries = [
                e
                for e in entries
                if e.get("yearOfStudy") in year_set
                or (include_mentees_of and e.get("mentorId") == include_mentees_of)
            ]

        def sort_key(e: Dict[str, Any]) -> Any:
            if lb_type in PLATFORM_SORT_FIELDS:
                rating_key, solved_key = PLATFORM_SORT_FIELDS[lb_type]
                rating_val = e.get(rating_key) or 0
                solved_val = e.get(solved_key) or 0
                return (
                    (solved_val, rating_val)
                    if platform_sort == "solved"
                    else (rating_val, solved_val)
                )
            if lb_type == "acm-potd":
                return (
                    e.get("potdsVerified") or 0,
                    e.get("potdStreak") or 0,
                    e.get("acmScore") or 0,
                )
            if lb_type == "most-improved":
                return (e.get("improvementDelta") or 0, e.get("acmScore") or 0)
            if lb_type == "most-consistent":
                return (e.get("currentStreak") or 0, e["components"]["D"])
            # Overall board: ACM score first, then the staff-priority ordering
            # (rating, solved volume, streak) as tie-breakers.
            return (
                e.get("acmScore") or 0,
                e.get("bestRating") or 0,
                e.get("totalSolved") or 0,
                e.get("overallStreak") or e.get("currentStreak") or 0,
            )

        entries.sort(key=sort_key, reverse=True)
        for idx, entry in enumerate(entries):
            entry["rank"] = idx + 1

        payload = {
            "type": lb_type,
            "sortBy": platform_sort if lb_type in PLATFORM_SORT_FIELDS else None,
            "year": normalized_year,
            "years": year_set,
            "generatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "entries": entries,
        }
        if self._cache_active and l1_key and redis_key:
            self._l1_cache.set(l1_key, payload)
            await self.redis.set_json(
                redis_key, payload, ttl_seconds=self.cache_ttl_seconds
            )
        return payload
