from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from urllib.parse import quote

import httpx

from .live_fetch import LIVE_FETCH_OFF_MSG

from .solved_history import merge_solved_history


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


class CodeforcesClient:
    base_url = "https://codeforces.com/api"

    async def fetch_profile(
        self,
        handle: str,
        member_id: str,
        existing: Optional[Dict[str, Any]],
        allow_live_fetch: bool,
    ) -> Dict[str, Any]:
        if not allow_live_fetch:
            if existing:
                return {
                    "stats": {
                        **existing,
                        "handle": handle,
                        "syncStatus": "error",
                        "lastError": LIVE_FETCH_OFF_MSG,
                    },
                    "contests": [],
                }
            return {
                "stats": {
                    "handle": handle,
                    "rating": None,
                    "maxRating": None,
                    "rank": None,
                    "maxRank": None,
                    "totalSubmissions": 0,
                    "acceptedSubmissions": 0,
                    "solvedCount": 0,
                    "topics": {},
                    "ratingDistribution": {},
                    "lastSyncedAt": None,
                    "syncStatus": "error",
                    "lastError": LIVE_FETCH_OFF_MSG,
                },
                "contests": [],
            }

        enc = quote(handle, safe="")
        async with httpx.AsyncClient(timeout=10.0) as client:
            info_res, rating_res, status_res = await asyncio.gather(
                client.get(f"{self.base_url}/user.info?handles={enc}"),
                client.get(f"{self.base_url}/user.rating?handle={enc}"),
                client.get(f"{self.base_url}/user.status?handle={enc}&from=1&count=1000"),
            )

        if info_res.status_code >= 400:
            if info_res.status_code == 400:
                # Codeforces answers 400 (FAILED: handle not found) for unknown handles.
                raise RuntimeError(f'Codeforces handle "{handle}" not found')
            raise RuntimeError(f"Codeforces user.info HTTP {info_res.status_code}")

        info_json = info_res.json()
        users = info_json.get("result") or []
        if not users:
            raise RuntimeError(f'Codeforces handle "{handle}" not found')
        user = users[0]

        submissions = (
            (status_res.json().get("result") or []) if status_res.status_code < 400 else []
        )

        solved_keys = set()
        topics: Dict[str, int] = {}
        rating_dist: Dict[str, int] = {}
        fresh_calendar: Dict[str, int] = {}
        earliest_fetched: Optional[str] = None
        recent_accepted: List[Dict[str, Any]] = []
        solved_entries: List[Dict[str, Any]] = []
        accepted_submissions = 0

        for sub in submissions:
            ts = sub.get("creationTimeSeconds")
            if ts:
                iso_date = datetime.fromtimestamp(ts, tz=timezone.utc).strftime(
                    "%Y-%m-%d"
                )
                fresh_calendar[iso_date] = fresh_calendar.get(iso_date, 0) + 1
                if not earliest_fetched or iso_date < earliest_fetched:
                    earliest_fetched = iso_date

            if sub.get("verdict") == "OK":
                accepted_submissions += 1
                problem = sub.get("problem") or {}
                cid = sub.get("contestId") or problem.get("contestId")
                if len(recent_accepted) < 30:
                    recent_accepted.append(
                        {
                            "id": sub["id"],
                            "contestId": cid,
                            "index": problem.get("index", ""),
                            "title": problem.get("name")
                            or f"{cid or ''}{problem.get('index', '')}",
                            "timestamp": ts,
                            "lang": sub.get("programmingLanguage") or "Unknown",
                            "url": (
                                f"https://codeforces.com/contest/{cid}/submission/{sub['id']}"
                                if cid
                                else None
                            ),
                        }
                    )
                key = f"{problem.get('contestId') or 'x'}-{problem.get('index', '')}"
                if cid and ts:
                    section = "gym" if int(cid) >= 100000 else "contest"
                    solved_entries.append(
                        {
                            "id": key,
                            "title": problem.get("name") or key,
                            "url": f"https://codeforces.com/{section}/{cid}/problem/{problem.get('index', '')}",
                            "submissionUrl": f"https://codeforces.com/{section}/{cid}/submission/{sub['id']}",
                            "rating": problem.get("rating"),
                            "tags": problem.get("tags") or [],
                            "lang": sub.get("programmingLanguage"),
                            "timestamp": ts,
                        }
                    )
                if key not in solved_keys:
                    solved_keys.add(key)
                    for tag in problem.get("tags") or []:
                        topics[tag] = topics.get(tag, 0) + 1
                    if problem.get("rating"):
                        bucket = str(problem["rating"])
                        rating_dist[bucket] = rating_dist.get(bucket, 0) + 1

        rating_rows = (
            (rating_res.json().get("result") or []) if rating_res.status_code < 400 else []
        )
        contests: List[Dict[str, Any]] = [
            {
                "id": f"cf-{member_id}-{c['contestId']}",
                "memberId": member_id,
                "platform": "Codeforces",
                "contestId": str(c["contestId"]),
                "contestName": c["contestName"],
                "date": datetime.fromtimestamp(
                    c["ratingUpdateTimeSeconds"], tz=timezone.utc
                ).strftime("%Y-%m-%d"),
                "rank": c["rank"],
                "ratingBefore": c["oldRating"],
                "ratingAfter": c["newRating"],
                "ratingDelta": c["newRating"] - c["oldRating"],
                "problemsSolved": 0,
            }
            for c in rating_rows
        ]

        submission_calendar: Dict[str, int] = {}
        ex = existing or {}
        if ex.get("submissionCalendar"):
            for d, cnt in ex["submissionCalendar"].items():
                if not earliest_fetched or d < earliest_fetched:
                    submission_calendar[d] = int(cnt)
        for d, cnt in fresh_calendar.items():
            submission_calendar[d] = cnt

        return {
            "stats": {
                "handle": user["handle"],
                "rating": user.get("rating", ex.get("rating")),
                "maxRating": user.get("maxRating", ex.get("maxRating")),
                "rank": user.get("rank", ex.get("rank")),
                "maxRank": user.get("maxRank", ex.get("maxRank")),
                "totalSubmissions": len(submissions),
                "acceptedSubmissions": accepted_submissions,
                "solvedCount": len(solved_keys),
                "topics": topics,
                "ratingDistribution": rating_dist,
                "submissionCalendar": submission_calendar,
                "recentAccepted": recent_accepted,
                "solvedByDate": merge_solved_history(ex.get("solvedByDate"), solved_entries),
                "lastSyncedAt": _utc_now_iso(),
                "syncStatus": "ok",
            },
            "contests": contests,
        }
