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

    async def fetch_club_contests(
        self,
        handles_by_member: Dict[str, str],
        allow_live_fetch: bool,
        *,
        date_str: Optional[str] = None,
        contest_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Fetch participation for all linked Codeforces handles in 1-2 API calls per contest."""
        if not allow_live_fetch or not handles_by_member:
            return {"contests": [], "errors": []}

        handle_to_members: Dict[str, List[str]] = {}
        unique_handles: List[str] = []
        seen_lower = set()
        for mid, raw_handle in handles_by_member.items():
            cleaned = (raw_handle or "").strip()
            if not cleaned:
                continue
            key = cleaned.lower()
            handle_to_members.setdefault(key, []).append(mid)
            if key not in seen_lower:
                seen_lower.add(key)
                unique_handles.append(cleaned)

        if not unique_handles:
            return {"contests": [], "errors": []}

        errors: List[str] = []
        target_cids: List[int] = []

        async with httpx.AsyncClient(timeout=12.0) as client:
            if contest_id:
                try:
                    target_cids = [int(str(contest_id).strip())]
                except ValueError:
                    return {
                        "contests": [],
                        "errors": [f'Codeforces: invalid contest ID "{contest_id}"'],
                    }
            elif date_str:
                list_res = await client.get(f"{self.base_url}/contest.list?gym=false")
                if list_res.status_code >= 400:
                    return {
                        "contests": [],
                        "errors": [f"Codeforces contest.list HTTP {list_res.status_code}"],
                    }
                rows = (list_res.json().get("result") or [])
                for c in rows:
                    if c.get("phase") != "FINISHED":
                        continue
                    start_ts = c.get("startTimeSeconds")
                    if not isinstance(start_ts, (int, float)):
                        continue
                    end_ts = start_ts + (c.get("durationSeconds") or 0)
                    start_d = datetime.fromtimestamp(start_ts, tz=timezone.utc).strftime("%Y-%m-%d")
                    end_d = datetime.fromtimestamp(end_ts, tz=timezone.utc).strftime("%Y-%m-%d")
                    if date_str in (start_d, end_d):
                        target_cids.append(int(c["id"]))
                        if len(target_cids) >= 5:
                            break
            else:
                return {"contests": [], "errors": []}

            if not target_cids:
                return {"contests": [], "errors": []}

            all_records: List[Dict[str, Any]] = []
            for cid in target_cids:
                handle_chunks = [
                    ";".join(unique_handles[i : i + 100])
                    for i in range(0, len(unique_handles), 100)
                ]
                rating_coro = client.get(f"{self.base_url}/contest.ratingChanges?contestId={cid}")
                standings_coros = [
                    client.get(
                        f"{self.base_url}/contest.standings?contestId={cid}"
                        f"&handles={quote(chunk, safe=';')}&showUnofficial=false"
                    )
                    for chunk in handle_chunks
                ]
                responses = await asyncio.gather(
                    rating_coro, *standings_coros, return_exceptions=True
                )
                rating_res = responses[0]
                standings_responses = responses[1:]

                standings_by_handle: Dict[str, Dict[str, Any]] = {}
                contest_name = f"Codeforces Contest #{cid}"
                contest_date = date_str or _utc_now_iso()[:10]
                standings_ok = False

                for st_res in standings_responses:
                    if isinstance(st_res, Exception) or st_res.status_code >= 400:
                        continue
                    payload = st_res.json()
                    if payload.get("status") != "OK":
                        continue
                    standings_ok = True
                    result = payload.get("result") or {}
                    c_meta = result.get("contest") or {}
                    if c_meta.get("name"):
                        contest_name = c_meta["name"]
                    if isinstance(c_meta.get("startTimeSeconds"), (int, float)):
                        contest_date = datetime.fromtimestamp(
                            c_meta["startTimeSeconds"], tz=timezone.utc
                        ).strftime("%Y-%m-%d")
                    for row in result.get("rows") or []:
                        solved = sum(
                            1
                            for pr in (row.get("problemResults") or [])
                            if float(pr.get("points") or 0) > 0
                        )
                        rank = row.get("rank")
                        for p_member in (row.get("party") or {}).get("members") or []:
                            h_lower = (p_member.get("handle") or "").lower()
                            if h_lower in handle_to_members:
                                standings_by_handle[h_lower] = {
                                    "rank": rank,
                                    "problemsSolved": solved,
                                }

                rating_by_handle: Dict[str, Dict[str, Any]] = {}
                if not isinstance(rating_res, Exception) and rating_res.status_code < 400:
                    r_payload = rating_res.json()
                    if r_payload.get("status") == "OK":
                        for r in r_payload.get("result") or []:
                            h_lower = (r.get("handle") or "").lower()
                            if r.get("contestName"):
                                contest_name = r["contestName"]
                            if h_lower in handle_to_members:
                                r_date = contest_date
                                if isinstance(r.get("ratingUpdateTimeSeconds"), (int, float)):
                                    r_date = datetime.fromtimestamp(
                                        r["ratingUpdateTimeSeconds"], tz=timezone.utc
                                    ).strftime("%Y-%m-%d")
                                rating_by_handle[h_lower] = {
                                    "rank": r.get("rank"),
                                    "ratingBefore": r.get("oldRating"),
                                    "ratingAfter": r.get("newRating"),
                                    "ratingDelta": r["newRating"] - r["oldRating"],
                                    "date": r_date,
                                }

                if not standings_ok and not rating_by_handle:
                    errors.append(f"Codeforces: could not fetch contest #{cid}")
                    continue

                seen_handles = set(rating_by_handle.keys()) | set(standings_by_handle.keys())
                for h_lower in seen_handles:
                    r_info = rating_by_handle.get(h_lower)
                    s_info = standings_by_handle.get(h_lower)
                    rec_date = (r_info or {}).get("date") or contest_date
                    rank = (r_info or {}).get("rank") or (s_info or {}).get("rank")
                    solved = (s_info or {}).get("problemsSolved", 0)
                    for mid in handle_to_members[h_lower]:
                        all_records.append(
                            {
                                "id": f"cf-{mid}-{cid}",
                                "memberId": mid,
                                "platform": "Codeforces",
                                "contestId": str(cid),
                                "contestName": contest_name,
                                "date": rec_date,
                                "rank": rank,
                                "ratingBefore": r_info.get("ratingBefore") if r_info else None,
                                "ratingAfter": r_info.get("ratingAfter") if r_info else None,
                                "ratingDelta": r_info.get("ratingDelta") if r_info else None,
                                "problemsSolved": solved,
                            }
                        )

            return {"contests": all_records, "errors": errors}
