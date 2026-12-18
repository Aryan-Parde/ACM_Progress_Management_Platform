from __future__ import annotations

import json
import math
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx

from ..streaks import streak_ending_now
from .live_fetch import LIVE_FETCH_OFF_MSG

from .solved_history import merge_solved_history


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _parse_badges(raw: Any) -> List[Dict[str, Any]]:
    """LeetCode badges as {id, name, icon, date}; icon paths made absolute."""
    out: List[Dict[str, Any]] = []
    for b in raw or []:
        icon = (b.get("icon") or "").strip()
        if icon.startswith("/"):
            icon = "https://leetcode.com" + icon
        name = (b.get("displayName") or "").strip()
        if not name:
            continue
        out.append(
            {
                "id": str(b.get("id") or name),
                "name": name,
                "icon": icon or None,
                "date": b.get("creationDate"),
            }
        )
    return out


def _reject_non_finite(_val: str) -> Any:
    raise ValueError("Non-finite JSON constant")


def _strict_json_loads(raw: str) -> Any:
    return json.loads(raw, parse_constant=_reject_non_finite)


def _safe_finite_float(val: Any) -> Optional[float]:
    if val is None or isinstance(val, bool):
        return None
    try:
        f = float(val)
        return f if math.isfinite(f) else None
    except (TypeError, ValueError):
        return None


def _safe_int(val: Any) -> Optional[int]:
    f = _safe_finite_float(val)
    return int(round(f)) if f is not None else None


def _build_leetcode_contests(
    member_id: str, raw_history: Any
) -> List[Dict[str, Any]]:
    history: List[Dict[str, Any]] = []
    for h in raw_history or []:
        if not isinstance(h, dict) or not h.get("attended"):
            continue
        contest = h.get("contest") or {}
        start_ts = _safe_int(contest.get("startTime"))
        rating = _safe_finite_float(h.get("rating"))
        if start_ts is None or rating is None:
            continue
        history.append({**h, "_start_ts": start_ts, "_rating": rating})
    history.sort(key=lambda item: item["_start_ts"])

    contests: List[Dict[str, Any]] = []
    for idx, h in enumerate(history):
        prev_rating = round(history[idx - 1]["_rating"]) if idx > 0 else None
        curr_rating = round(h["_rating"])
        start_ts = h["_start_ts"]
        contest = h.get("contest") or {}
        contests.append(
            {
                "id": f"lc-{member_id}-{start_ts}",
                "memberId": member_id,
                "platform": "LeetCode",
                "contestId": str(start_ts),
                "contestName": contest.get("title") or f"LeetCode Contest {start_ts}",
                "date": datetime.fromtimestamp(start_ts, tz=timezone.utc).strftime(
                    "%Y-%m-%d"
                ),
                "rank": _safe_int(h.get("ranking")),
                "ratingBefore": prev_rating,
                "ratingAfter": curr_rating,
                "ratingDelta": (
                    curr_rating - prev_rating if prev_rating is not None else None
                ),
                "problemsSolved": _safe_int(h.get("problemsSolved")) or 0,
            }
        )
    return contests


class LeetCodeClient:
    endpoint = "https://leetcode.com/graphql"

    async def _fetch_question_details(self, slugs: List[str]) -> Dict[str, Dict[str, Any]]:
        """Difficulty and topic tags for several problems in one request.
        Best effort: returns {} if LeetCode refuses or times out."""
        unique = list(dict.fromkeys(s for s in slugs if re.fullmatch(r"[a-z0-9-]+", s or "")))
        if not unique:
            return {}
        fields = " ".join(
            f'q{i}: question(titleSlug: "{slug}") {{ titleSlug difficulty topicTags {{ name }} }}'
            for i, slug in enumerate(unique)
        )
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                res = await client.post(
                    self.endpoint,
                    headers={"Content-Type": "application/json", "User-Agent": "acm-codehub-sync/1.0"},
                    json={"query": f"query {{ {fields} }}"},
                )
            data = res.json().get("data") or {}
        except Exception:
            return {}
        out: Dict[str, Dict[str, Any]] = {}
        for q in data.values():
            if q and q.get("titleSlug"):
                out[q["titleSlug"]] = {
                    "difficulty": q.get("difficulty"),
                    "tags": [t["name"] for t in (q.get("topicTags") or []) if t.get("name")],
                }
        return out

    async def fetch_profile(
        self,
        username: str,
        member_id: str,
        existing: Optional[Dict[str, Any]],
        allow_live_fetch: bool,
    ) -> Dict[str, Any]:
        if not allow_live_fetch:
            if existing:
                return {
                    "stats": {
                        **existing,
                        "username": username,
                        "syncStatus": "error",
                        "lastError": LIVE_FETCH_OFF_MSG,
                    },
                    "contests": [],
                }
            return {
                "stats": {
                    "username": username,
                    "globalRanking": None,
                    "reputation": 0,
                    "totalSolved": 0,
                    "easySolved": 0,
                    "mediumSolved": 0,
                    "hardSolved": 0,
                    "contestRating": None,
                    "contestGlobalRanking": None,
                    "contestsAttended": 0,
                    "currentStreak": 0,
                    "activeDays": 0,
                    "languages": {},
                    "topics": {},
                    "submissionCalendar": {},
                    "recentSubmissions": [],
                    "lastSyncedAt": None,
                    "syncStatus": "error",
                    "lastError": LIVE_FETCH_OFF_MSG,
                },
                "contests": [],
            }

        query = """
          query getUserProfile($username: String!) {
            matchedUser(username: $username) {
              username
              profile { ranking reputation }
              submitStatsGlobal {
                acSubmissionNum { difficulty count }
              }
              languageProblemCount { languageName problemsSolved }
              tagProblemCounts {
                advanced { tagName problemsSolved }
                intermediate { tagName problemsSolved }
                fundamental { tagName problemsSolved }
              }
              submissionCalendar
              badges { id displayName icon creationDate }
            }
            userContestRanking(username: $username) {
              attendedContestsCount
              rating
              globalRanking
            }
            userContestRankingHistory(username: $username) {
              attended
              rating
              ranking
              problemsSolved
              contest { title startTime }
            }
            recentAcSubmissionList(username: $username, limit: 20) {
              id
              title
              titleSlug
              timestamp
              lang
            }
          }
        """

        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.post(
                self.endpoint,
                headers={
                    "Content-Type": "application/json",
                    "User-Agent": "acm-codehub-sync/1.0",
                },
                json={"query": query, "variables": {"username": username}},
            )

        if res.status_code != 200:
            raise RuntimeError(f"LeetCode GraphQL HTTP {res.status_code}")

        try:
            payload = _strict_json_loads(res.text)
        except Exception as exc:
            raise RuntimeError(f"LeetCode returned invalid JSON: {exc}") from exc
        data = payload.get("data") or {}
        user = data.get("matchedUser")
        if not user:
            errors = payload.get("errors") or []
            detail = errors[0].get("message") if errors else None
            if detail and "does not exist" not in detail:
                raise RuntimeError(f"LeetCode error for \"{username}\": {detail}")
            raise RuntimeError(f'LeetCode user "{username}" not found')

        # userCalendar (active days) is refused for users whose
        # calendar is private, so fetch it separately and tolerate failure.
        cal_info: Dict[str, Any] = {}
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                cal_res = await client.post(
                    self.endpoint,
                    headers={
                        "Content-Type": "application/json",
                        "User-Agent": "acm-codehub-sync/1.0",
                    },
                    json={
                        "query": "query($username: String!) { matchedUser(username: $username) { userCalendar { totalActiveDays } } }",
                        "variables": {"username": username},
                    },
                )
            if cal_res.status_code == 200:
                cal_payload = _strict_json_loads(cal_res.text)
                cal_user = ((cal_payload.get("data") or {}).get("matchedUser")) or {}
                cal_info = cal_user.get("userCalendar") or {}
        except Exception:
            cal_info = {}

        counts = (user.get("submitStatsGlobal") or {}).get("acSubmissionNum") or []

        def get_count(diff: str) -> int:
            for c in counts:
                if c.get("difficulty") == diff:
                    return int(c.get("count") or 0)
            return 0

        languages: Dict[str, int] = {
            l["languageName"]: int(l["problemsSolved"])
            for l in (user.get("languageProblemCount") or [])
        }

        topics: Dict[str, int] = {}
        tag_counts = user.get("tagProblemCounts") or {}
        for group_name in ("fundamental", "intermediate", "advanced"):
            for t in tag_counts.get(group_name) or []:
                name = t["tagName"]
                topics[name] = topics.get(name, 0) + int(t["problemsSolved"])

        ex = existing or {}
        fresh_calendar: Dict[str, int] = {}
        raw_cal_str = user.get("submissionCalendar")
        if raw_cal_str:
            try:
                raw_cal = _strict_json_loads(raw_cal_str) if isinstance(raw_cal_str, str) else raw_cal_str
            except Exception:
                raw_cal = {}
            if isinstance(raw_cal, dict):
                for ts, count in raw_cal.items():
                    ts_f = _safe_finite_float(ts)
                    cnt_i = _safe_int(count)
                    if ts_f is None or cnt_i is None or cnt_i < 0:
                        continue
                    try:
                        iso = datetime.fromtimestamp(ts_f, tz=timezone.utc).strftime(
                            "%Y-%m-%d"
                        )
                    except (OSError, OverflowError, ValueError):
                        continue
                    fresh_calendar[iso] = fresh_calendar.get(iso, 0) + cnt_i

        submission_calendar: Dict[str, int] = {}
        if isinstance(ex.get("submissionCalendar"), dict):
            for d, cnt in ex["submissionCalendar"].items():
                cnt_i = _safe_int(cnt)
                if cnt_i is not None and cnt_i > 0:
                    submission_calendar[str(d)] = cnt_i
        for d, cnt in fresh_calendar.items():
            prev_cnt = submission_calendar.get(d, 0)
            submission_calendar[d] = max(prev_cnt, cnt)

        contest_info = data.get("userContestRanking") or {}
        contest_rating_f = _safe_finite_float(contest_info.get("rating"))

        recent_ac = data.get("recentAcSubmissionList") or []
        details = await self._fetch_question_details(
            [r.get("titleSlug") for r in recent_ac if r.get("titleSlug")]
        )
        solved_entries = [
            {
                "id": r["titleSlug"],
                "title": r.get("title") or r["titleSlug"],
                "url": f"https://leetcode.com/problems/{r['titleSlug']}/",
                "difficulty": (details.get(r["titleSlug"]) or {}).get("difficulty"),
                "tags": (details.get(r["titleSlug"]) or {}).get("tags") or [],
                "lang": r.get("lang"),
                "timestamp": r.get("timestamp"),
            }
            for r in recent_ac
            if r.get("titleSlug")
        ]
        profile_info = user.get("profile") or {}
        if not cal_info and submission_calendar:
            cal_info = {
                "totalActiveDays": len(submission_calendar),
            }

        stats: Dict[str, Any] = {
            "username": user["username"],
            "globalRanking": profile_info.get("ranking", ex.get("globalRanking")),
            "reputation": profile_info.get("reputation", ex.get("reputation", 0)),
            "totalSolved": get_count("All"),
            "easySolved": get_count("Easy"),
            "mediumSolved": get_count("Medium"),
            "hardSolved": get_count("Hard"),
            "contestRating": (
                round(contest_rating_f)
                if contest_rating_f is not None
                else ex.get("contestRating")
            ),
            "contestGlobalRanking": contest_info.get(
                "globalRanking", ex.get("contestGlobalRanking")
            ),
            "contestsAttended": contest_info.get(
                "attendedContestsCount", ex.get("contestsAttended", 0)
            ),
            # LeetCode's own "streak" is the longest one, so work it out instead.
            "currentStreak": streak_ending_now(
                d for d, count in submission_calendar.items() if count > 0
            ),
            "activeDays": cal_info.get("totalActiveDays", ex.get("activeDays", 0)),
            "languages": languages,
            "topics": topics,
            "submissionCalendar": submission_calendar,
            "recentSubmissions": recent_ac,
            "solvedByDate": merge_solved_history(ex.get("solvedByDate"), solved_entries),
            "badges": _parse_badges(user.get("badges")),
            "lastSyncedAt": _utc_now_iso(),
            "syncStatus": "ok",
        }

        contests = _build_leetcode_contests(
            member_id, data.get("userContestRankingHistory")
        )
        return {"stats": stats, "contests": contests}

    async def fetch_contest_history(
        self, username: str, member_id: str, allow_live_fetch: bool
    ) -> List[Dict[str, Any]]:
        """Fetch only userContestRankingHistory for lightweight contest syncs."""
        if not allow_live_fetch:
            return []

        query = """
          query getUserContests($username: String!) {
            userContestRankingHistory(username: $username) {
              attended
              rating
              ranking
              problemsSolved
              contest { title startTime }
            }
          }
        """
        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.post(
                self.endpoint,
                headers={
                    "Content-Type": "application/json",
                    "User-Agent": "acm-codehub-sync/1.0",
                },
                json={"query": query, "variables": {"username": username}},
            )
        if res.status_code != 200:
            raise RuntimeError(f"LeetCode GraphQL HTTP {res.status_code}")

        try:
            payload = _strict_json_loads(res.text)
        except Exception as exc:
            raise RuntimeError(f"LeetCode returned invalid JSON: {exc}") from exc
        data = payload.get("data") or {}
        if data.get("userContestRankingHistory") is None and payload.get("errors"):
            detail = payload["errors"][0].get("message") or "LeetCode contest fetch error"
            raise RuntimeError(f'LeetCode error for "{username}": {detail}')

        return _build_leetcode_contests(
            member_id, data.get("userContestRankingHistory")
        )
