from __future__ import annotations

import asyncio
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from urllib.parse import quote

import httpx

from .live_fetch import LIVE_FETCH_OFF_MSG

from .solved_history import merge_solved_history

_CF_HANDLE_RE = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")


def _is_valid_cf_handle(handle: str) -> bool:
    h = (handle or "").strip()
    return bool(h and h != "." and ".." not in h and _CF_HANDLE_RE.fullmatch(h))


def _safe_json(res: httpx.Response) -> Any:
    try:
        return res.json()
    except Exception:
        return None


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

        cleaned_handle = (handle or "").strip()
        if not _is_valid_cf_handle(cleaned_handle):
            raise RuntimeError(f'Invalid Codeforces handle "{handle}"')

        enc = quote(cleaned_handle, safe="")
        async with httpx.AsyncClient(timeout=10.0) as client:
            # Query sequentially with small gaps so Codeforces does not self-rate-limit (429/503).
            info_res = await client.get(f"{self.base_url}/user.info?handles={enc}")
            if info_res.status_code >= 400:
                if info_res.status_code == 400:
                    # Codeforces answers 400 (FAILED: handle not found) for unknown handles.
                    raise RuntimeError(f'Codeforces handle "{cleaned_handle}" not found')
                raise RuntimeError(f"Codeforces user.info HTTP {info_res.status_code}")
            if info_res.status_code != 200:
                raise RuntimeError(f"Codeforces user.info HTTP {info_res.status_code}")

            info_json = _safe_json(info_res)
            if not isinstance(info_json, dict) or info_json.get("status") != "OK":
                comment = (info_json or {}).get("comment") if isinstance(info_json, dict) else "invalid response"
                raise RuntimeError(f'Codeforces user.info failed for "{cleaned_handle}": {comment}')
            users = info_json.get("result") or []
            if not users:
                raise RuntimeError(f'Codeforces handle "{cleaned_handle}" not found')
            user = users[0]

            await asyncio.sleep(0.25)
            rating_res = await client.get(f"{self.base_url}/user.rating?handle={enc}")
            if rating_res.status_code != 200:
                raise RuntimeError(f"Codeforces user.rating HTTP {rating_res.status_code}")
            rating_json = _safe_json(rating_res)
            if not isinstance(rating_json, dict) or rating_json.get("status") != "OK":
                comment = (rating_json or {}).get("comment") if isinstance(rating_json, dict) else "invalid response"
                raise RuntimeError(f'Codeforces user.rating failed for "{cleaned_handle}": {comment}')
            rating_rows = rating_json.get("result") or []

            submissions: List[Dict[str, Any]] = []
            page_size = 1000
            max_pages = 5
            truncated = False
            for page in range(max_pages):
                await asyncio.sleep(0.25)
                offset = page * page_size + 1
                status_res = await client.get(
                    f"{self.base_url}/user.status?handle={enc}&from={offset}&count={page_size}"
                )
                if status_res.status_code != 200:
                    raise RuntimeError(f"Codeforces user.status HTTP {status_res.status_code}")
                status_json = _safe_json(status_res)
                if not isinstance(status_json, dict) or status_json.get("status") != "OK":
                    comment = (status_json or {}).get("comment") if isinstance(status_json, dict) else "invalid response"
                    raise RuntimeError(f'Codeforces user.status failed for "{cleaned_handle}": {comment}')
                batch = status_json.get("result") or []
                submissions.extend(batch)
                if len(batch) < page_size:
                    break
                if page == max_pages - 1:
                    truncated = True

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
                key = f"{cid or 'x'}-{problem.get('index', '')}"
                if cid and ts:
                    try:
                        section = "gym" if int(cid) >= 100000 else "contest"
                    except (TypeError, ValueError):
                        section = "contest"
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
            if truncated and earliest_fetched and d == earliest_fetched:
                old_cnt = int((ex.get("submissionCalendar") or {}).get(d) or 0)
                submission_calendar[d] = max(old_cnt, cnt)
            else:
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
        errors: List[str] = []
        for mid, raw_handle in handles_by_member.items():
            cleaned = (raw_handle or "").strip()
            if not cleaned:
                continue
            if not _is_valid_cf_handle(cleaned):
                errors.append(f'Codeforces: skipped invalid handle "{cleaned}"')
                continue
            key = cleaned.lower()
            handle_to_members.setdefault(key, []).append(mid)
            if key not in seen_lower:
                seen_lower.add(key)
                unique_handles.append(cleaned)

        if not unique_handles:
            return {"contests": [], "errors": errors}

        target_cids: List[int] = []
        contest_start_dates: Dict[int, str] = {}

        async def _fetch_standings_chunk(
            client: httpx.AsyncClient, cid: int, handles: List[str]
        ) -> List[Dict[str, Any]]:
            if not handles:
                return []
            joined = ";".join(handles)
            try:
                res = await client.get(
                    f"{self.base_url}/contest.standings?contestId={cid}"
                    f"&handles={quote(joined, safe=';')}&showUnofficial=false"
                )
            except Exception as err:
                if len(handles) == 1:
                    errors.append(f"Codeforces: standings error for {handles[0]} ({type(err).__name__})")
                    return []
                return []
            if res.status_code == 200:
                payload = _safe_json(res)
                if isinstance(payload, dict) and payload.get("status") == "OK":
                    return [payload]
            if res.status_code == 400 and len(handles) > 1:
                mid_idx = len(handles) // 2
                left = await _fetch_standings_chunk(client, cid, handles[:mid_idx])
                right = await _fetch_standings_chunk(client, cid, handles[mid_idx:])
                return left + right
            return []

        async with httpx.AsyncClient(timeout=12.0) as client:
            if contest_id:
                try:
                    target_cids = [int(str(contest_id).strip())]
                except ValueError:
                    return {
                        "contests": [],
                        "errors": errors + [f'Codeforces: invalid contest ID "{contest_id}"'],
                    }
            elif date_str:
                list_res = await client.get(f"{self.base_url}/contest.list?gym=false")
                if list_res.status_code != 200:
                    return {
                        "contests": [],
                        "errors": errors + [f"Codeforces contest.list HTTP {list_res.status_code}"],
                    }
                list_payload = _safe_json(list_res)
                if not isinstance(list_payload, dict) or list_payload.get("status") != "OK":
                    return {
                        "contests": [],
                        "errors": errors + ["Codeforces contest.list failed"],
                    }
                rows = list_payload.get("result") or []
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
                        cid_int = int(c["id"])
                        target_cids.append(cid_int)
                        contest_start_dates[cid_int] = start_d
                        if len(target_cids) >= 5:
                            break
            else:
                return {"contests": [], "errors": errors}

            if not target_cids:
                return {"contests": [], "errors": errors}

            all_records: List[Dict[str, Any]] = []
            for cid in target_cids:
                handle_chunks = [
                    unique_handles[i : i + 100]
                    for i in range(0, len(unique_handles), 100)
                ]
                try:
                    rating_res: Any = await client.get(
                        f"{self.base_url}/contest.ratingChanges?contestId={cid}"
                    )
                except Exception as err:
                    rating_res = err
                standings_payloads: List[Dict[str, Any]] = []
                for chunk in handle_chunks:
                    standings_payloads.extend(
                        await _fetch_standings_chunk(client, cid, chunk)
                    )

                standings_by_handle: Dict[str, Dict[str, Any]] = {}
                contest_name = f"Codeforces Contest #{cid}"
                contest_date = contest_start_dates.get(cid) or date_str or _utc_now_iso()[:10]
                standings_ok = bool(standings_payloads)

                for payload in standings_payloads:
                    result = payload.get("result") or {}
                    c_meta = result.get("contest") or {}
                    if c_meta.get("name"):
                        contest_name = c_meta["name"]
                    if isinstance(c_meta.get("startTimeSeconds"), (int, float)):
                        contest_date = datetime.fromtimestamp(
                            c_meta["startTimeSeconds"], tz=timezone.utc
                        ).strftime("%Y-%m-%d")
                    for row in result.get("rows") or []:
                        solved = 0
                        for pr in row.get("problemResults") or []:
                            try:
                                if float(pr.get("points") or 0) > 0:
                                    solved += 1
                            except (TypeError, ValueError):
                                continue
                        rank = row.get("rank")
                        for p_member in (row.get("party") or {}).get("members") or []:
                            h_lower = (p_member.get("handle") or "").lower()
                            if h_lower in handle_to_members:
                                standings_by_handle[h_lower] = {
                                    "rank": rank,
                                    "problemsSolved": solved,
                                }

                rating_by_handle: Dict[str, Dict[str, Any]] = {}
                if not isinstance(rating_res, Exception) and rating_res.status_code == 200:
                    r_payload = _safe_json(rating_res)
                    if isinstance(r_payload, dict) and r_payload.get("status") == "OK":
                        for r in r_payload.get("result") or []:
                            h_lower = (r.get("handle") or "").lower()
                            if r.get("contestName"):
                                contest_name = r["contestName"]
                            if h_lower in handle_to_members:
                                rating_by_handle[h_lower] = {
                                    "rank": r.get("rank"),
                                    "ratingBefore": r.get("oldRating"),
                                    "ratingAfter": r.get("newRating"),
                                    "ratingDelta": r["newRating"] - r["oldRating"],
                                    "date": contest_date,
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
