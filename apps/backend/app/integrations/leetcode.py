from __future__ import annotations

import json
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


def _build_leetcode_contests(
    member_id: str, raw_history: Any
) -> List[Dict[str, Any]]:
    history = [h for h in (raw_history or []) if h.get("attended")]
    contests: List[Dict[str, Any]] = []
    for idx, h in enumerate(history):
        prev_rating = round(history[idx - 1]["rating"]) if idx > 0 else None
        curr_rating = round(h["rating"])
        start_ts = h["contest"]["startTime"]
        contests.append(
            {
                "id": f"lc-{member_id}-{start_ts}",
                "memberId": member_id,
                "platform": "LeetCode",
                "contestId": str(start_ts),
                "contestName": h["contest"]["title"],
                "date": datetime.fromtimestamp(start_ts, tz=timezone.utc).strftime(
                    "%Y-%m-%d"
                ),
                "rank": h.get("ranking"),
                "ratingBefore": prev_rating,
                "ratingAfter": curr_rating,
                "ratingDelta": (
                    curr_rating - prev_rating if prev_rating is not None else None
                ),
                "problemsSolved": h.get("problemsSolved", 0),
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

        if res.status_code >= 400:
            raise RuntimeError(f"LeetCode GraphQL HTTP {res.status_code}")

        payload = res.json()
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
            cal_user = ((cal_res.json().get("data") or {}).get("matchedUser")) or {}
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

        submission_calendar: Dict[str, int] = {}
        raw_cal_str = user.get("submissionCalendar")
        if raw_cal_str:
            raw_cal = json.loads(raw_cal_str)
            for ts, count in raw_cal.items():
                iso = datetime.fromtimestamp(float(ts), tz=timezone.utc).strftime(
                    "%Y-%m-%d"
                )
                submission_calendar[iso] = submission_calendar.get(iso, 0) + int(count)

        contest_info = data.get("userContestRanking") or {}
        ex = existing or {}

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
                round(contest_info["rating"])
                if contest_info.get("rating")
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
        if res.status_code >= 400:
            raise RuntimeError(f"LeetCode GraphQL HTTP {res.status_code}")

        payload = res.json()
        data = payload.get("data") or {}
        if data.get("userContestRankingHistory") is None and payload.get("errors"):
            detail = payload["errors"][0].get("message") or "LeetCode contest fetch error"
            raise RuntimeError(f'LeetCode error for "{username}": {detail}')

        return _build_leetcode_contests(
            member_id, data.get("userContestRankingHistory")
        )
