from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


class LeetCodeClient:
    endpoint = "https://leetcode.com/graphql"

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
                        "lastSyncedAt": _utc_now_iso(),
                        "syncStatus": "ok",
                        "lastError": None,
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
                    "lastSyncedAt": _utc_now_iso(),
                    "syncStatus": "ok",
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
              userCalendar {
                streak
                totalActiveDays
                submissionCalendar
              }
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
            raise RuntimeError(f'LeetCode user "{username}" not found')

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
        raw_cal_str = (user.get("userCalendar") or {}).get("submissionCalendar")
        if raw_cal_str:
            raw_cal = json.loads(raw_cal_str)
            for ts, count in raw_cal.items():
                iso = datetime.fromtimestamp(float(ts), tz=timezone.utc).strftime(
                    "%Y-%m-%d"
                )
                submission_calendar[iso] = submission_calendar.get(iso, 0) + int(count)

        contest_info = data.get("userContestRanking") or {}
        ex = existing or {}
        profile_info = user.get("profile") or {}
        cal_info = user.get("userCalendar") or {}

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
            "currentStreak": cal_info.get("streak", ex.get("currentStreak", 0)),
            "activeDays": cal_info.get("totalActiveDays", ex.get("activeDays", 0)),
            "languages": languages,
            "topics": topics,
            "submissionCalendar": submission_calendar,
            "recentSubmissions": data.get("recentAcSubmissionList") or [],
            "lastSyncedAt": _utc_now_iso(),
            "syncStatus": "ok",
        }

        history = [
            h
            for h in (data.get("userContestRankingHistory") or [])
            if h.get("attended")
        ]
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

        return {"stats": stats, "contests": contests}
