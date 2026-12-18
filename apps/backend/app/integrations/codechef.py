from __future__ import annotations

import asyncio
import json
import math
import re
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from urllib.parse import quote

import httpx

from .live_fetch import LIVE_FETCH_OFF_MSG

from .solved_history import merge_solved_history


def _reject_non_finite(_val: str) -> Any:
    raise ValueError("Non-finite JSON constant")


def _strict_json_loads(raw: str) -> Any:
    return json.loads(raw, parse_constant=_reject_non_finite)


def _safe_int(val: Any) -> Optional[int]:
    if val is None or isinstance(val, bool):
        return None
    try:
        f = float(val)
        if not math.isfinite(f):
            return None
        return int(f)
    except (TypeError, ValueError):
        return None


def _parse_codechef_end_date_utc(raw: Any) -> str:
    s = str(raw or "").strip()
    if not s:
        return ""
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        return s
    normalized = s.replace(" ", "T")
    try:
        has_tz = bool(re.search(r"(Z|[+-]\d{2}:\d{2})$", normalized))
        dt = datetime.fromisoformat(
            normalized.replace("Z", "+00:00") if has_tz else f"{normalized}+05:30"
        )
        return dt.astimezone(timezone.utc).strftime("%Y-%m-%d")
    except ValueError:
        return s[:10] if re.match(r"^\d{4}-\d{2}-\d{2}", s) else ""


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def parse_codechef_time(raw: str, now_ms: Optional[int] = None) -> Optional[int]:
    if now_ms is None:
        now_ms = int(time.time() * 1000)
    s = raw.strip()
    if not s:
        return None

    m = re.match(r"^(\d+)\s*sec", s, re.IGNORECASE)
    if m:
        return int((now_ms - int(m.group(1)) * 1000) // 1000)

    m = re.match(r"^(\d+)\s*min", s, re.IGNORECASE)
    if m:
        return int((now_ms - int(m.group(1)) * 60_000) // 1000)

    m = re.match(r"^(\d+)\s*hour", s, re.IGNORECASE)
    if m:
        return int((now_ms - int(m.group(1)) * 3600_000) // 1000)

    m = re.match(r"^(\d+)\s*day", s, re.IGNORECASE)
    if m:
        return int((now_ms - int(m.group(1)) * 86400_000) // 1000)

    m = re.match(
        r"^(\d{1,2}):(\d{2})\s*(AM|PM)\s*(\d{2})/(\d{2})/(\d{2,4})$",
        s,
        re.IGNORECASE,
    )
    if m:
        hour = int(m.group(1))
        minute = m.group(2)
        ampm = m.group(3).upper()
        dd, mm, yy_raw = m.group(4), m.group(5), m.group(6)
        yy = f"20{yy_raw}" if len(yy_raw) == 2 else yy_raw
        if ampm == "PM" and hour != 12:
            hour += 12
        if ampm == "AM" and hour == 12:
            hour = 0
        hh = str(hour).zfill(2)
        try:
            dt = datetime.fromisoformat(f"{yy}-{mm}-{dd}T{hh}:{minute}:00+05:30")
            return int(dt.timestamp())
        except ValueError:
            return None

    return None


def parse_codechef_recent_submissions(
    content_html: str, now_ms: Optional[int] = None
) -> List[Dict[str, Any]]:
    if now_ms is None:
        now_ms = int(time.time() * 1000)
    results: List[Dict[str, Any]] = []
    for row_match in re.finditer(r"<tr[^>]*>([\s\S]*?)</tr>", content_html, re.I):
        row = row_match.group(1)
        if not (
            re.search(r"title=['\"]accepted['\"]", row, re.I)
            or re.search(r"tick-icon\.gif", row, re.I)
        ):
            continue

        prob_match = re.search(r"/problems/([A-Z0-9_]+)", row, re.I) or re.search(
            r"<td[^>]*title=['\"]([A-Z0-9_]+)['\"][^>]*>\s*<a", row, re.I
        )
        if not prob_match:
            continue
        problem_code = prob_match.group(1).upper()

        time_match = re.search(
            r"class=['\"]tooltiptext['\"]>([^<]+)<", row, re.I
        ) or re.search(r"<td[^>]*title=['\"]([^'\"]+)['\"]", row, re.I)
        ts = parse_codechef_time(time_match.group(1), now_ms) if time_match else None
        if not ts:
            continue

        sol_match = re.search(r"/viewsolution/(\d+)", row, re.I)
        td_cells = [
            re.sub(r"<[^>]+>", "", m.group(1)).strip()
            for m in re.finditer(r"<td\b[^>]*>([\s\S]*?)</td>", row, re.I)
        ]
        lang = td_cells[3] if len(td_cells) > 3 and td_cells[3] else "Unknown"

        item: Dict[str, Any] = {
            "problemCode": problem_code,
            "timestamp": ts,
            "lang": lang,
        }
        if sol_match:
            item["submissionId"] = sol_match.group(1)
            item["url"] = f"https://www.codechef.com/viewsolution/{sol_match.group(1)}"
        results.append(item)

    return results


def parse_codechef_submission_calendar(
    content_html: str, now_ms: Optional[int] = None
) -> Dict[str, int]:
    if now_ms is None:
        now_ms = int(time.time() * 1000)
    calendar: Dict[str, int] = {}
    for row_match in re.finditer(r"<tr[^>]*>([\s\S]*?)</tr>", content_html, re.I):
        row = row_match.group(1)
        time_match = re.search(
            r"class=['\"]tooltiptext['\"]>([^<]+)<", row, re.I
        ) or re.search(r"<td[^>]*title=['\"]([^'\"]+)['\"]", row, re.I)
        ts = parse_codechef_time(time_match.group(1), now_ms) if time_match else None
        if not ts:
            continue
        iso_date = datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%d")
        calendar[iso_date] = calendar.get(iso_date, 0) + 1
    return calendar


def parse_codechef_badges(html: str) -> List[Dict[str, Any]]:
    """Badges from the profile page: {id, name, icon, description}."""
    out: List[Dict[str, Any]] = []
    for m in re.finditer(r"<div class=['\"]badge['\"]>([\s\S]*?)</div>\s*</div>", html or "", re.I):
        block = m.group(1)
        title = re.search(r"badge__title['\"]>([^<]+)<", block, re.I)
        if not title:
            continue
        img = re.search(r"<img[^>]+src=['\"]([^'\"]+)['\"]", block, re.I)
        desc = re.search(r"badge__description['\"]>([\s\S]*?)</p>", block, re.I)
        name = title.group(1).strip()
        out.append(
            {
                "id": name,
                "name": name,
                "icon": img.group(1) if img else None,
                "description": re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", desc.group(1))).strip()
                if desc
                else None,
            }
        )
    return out


def parse_codechef_contests(html: str, member_id: str) -> List[Dict[str, Any]]:
    """Extract rated contest participation from a CodeChef profile HTML page."""
    contests: List[Dict[str, Any]] = []
    all_rating_match = re.search(r"all_rating\s*=\s*(\[[\s\S]*?\]);", html or "")
    if not all_rating_match:
        return contests
    try:
        parsed = _strict_json_loads(all_rating_match.group(1))
    except Exception:
        return contests
    if not isinstance(parsed, list):
        return contests

    for idx, c in enumerate(parsed):
        if not isinstance(c, dict):
            continue
        prev_rating = (
            _safe_int(parsed[idx - 1].get("rating"))
            if idx > 0 and isinstance(parsed[idx - 1], dict)
            else None
        )
        curr_rating = _safe_int(c.get("rating"))
        end_date = _parse_codechef_end_date_utc(c.get("end_date"))
        contests.append(
            {
                "id": f"cc-{member_id}-{c.get('code', idx)}",
                "memberId": member_id,
                "platform": "CodeChef",
                "contestId": str(c.get("code", idx)),
                "contestName": c.get("name") or c.get("code") or "CodeChef Contest",
                "date": end_date,
                "rank": _safe_int(c.get("rank")),
                "ratingBefore": prev_rating,
                "ratingAfter": curr_rating,
                "ratingDelta": (
                    curr_rating - prev_rating
                    if prev_rating is not None and curr_rating is not None
                    else None
                ),
                "problemsSolved": 0,
            }
        )
    return contests


def parse_codechef_profile_html(
    html: str,
    username: str,
    member_id: str,
    existing: Optional[Dict[str, Any]],
    recent_accepted: Optional[List[Dict[str, Any]]] = None,
    recent_calendar: Optional[Dict[str, int]] = None,
    partial_error: bool = False,
) -> Dict[str, Any]:
    contests = parse_codechef_contests(html, member_id)
    latest_contest_rating: Optional[int] = (
        contests[-1]["ratingAfter"] if contests else None
    )

    rating_match = re.search(r'class="rating-number"[^>]*>\s*(\d+)', html, re.I)
    high_match = re.search(r"Highest Rating[^0-9]{0,40}(\d+)", html, re.I)
    stars_match = re.search(r'class="rating-star"[^>]*>([\s\S]*?)</div>', html, re.I)

    global_rank_match = re.search(
        r"([\d,]+)\s*</strong>(?:\s*</a>)?(?:\s|<[^>]+>){0,60}?Global Rank",
        html,
        re.I,
    ) or re.search(r"Global Rank[\s\S]{0,120}?<strong>\s*([\d,]+)", html, re.I)
    country_rank_match = re.search(
        r"([\d,]+)\s*</strong>(?:\s*</a>)?(?:\s|<[^>]+>){0,60}?Country Rank",
        html,
        re.I,
    ) or re.search(r"Country Rank[\s\S]{0,120}?<strong>\s*([\d,]+)", html, re.I)

    solved_match = re.search(r"Total Problems Solved:\s*(\d+)", html, re.I) or re.search(
        r"Fully Solved\s*\((\d+)\)", html, re.I
    )

    solved_codes = set()
    problems_sec = re.search(r"problems-solved[\s\S]*?</section>", html, re.I)
    if problems_sec:
        for m in re.finditer(r"/problems/([A-Z0-9_]+)", problems_sec.group(0), re.I):
            solved_codes.add(m.group(1).upper())
    for r in recent_accepted or []:
        solved_codes.add(r["problemCode"])

    def parse_rank(m: Optional[re.Match]) -> Optional[int]:
        return int(m.group(1).replace(",", "")) if m else None

    ex = existing or {}
    rating = (
        int(rating_match.group(1))
        if rating_match
        else (latest_contest_rating if latest_contest_rating is not None else ex.get("rating"))
    )
    star_count = (
        len(re.findall(r"&#9733;|★", stars_match.group(1))) if stars_match else 0
    )

    fresh_calendar: Dict[str, int] = dict(recent_calendar or {})
    if not fresh_calendar:
        for r in recent_accepted or []:
            iso_date = datetime.fromtimestamp(
                r["timestamp"], tz=timezone.utc
            ).strftime("%Y-%m-%d")
            fresh_calendar[iso_date] = fresh_calendar.get(iso_date, 0) + 1

    fresh_dates = sorted(fresh_calendar.keys())
    earliest_fresh = fresh_dates[0] if fresh_dates else None

    submission_calendar: Dict[str, int] = {}
    if ex.get("submissionCalendar"):
        for d, cnt in ex["submissionCalendar"].items():
            if not earliest_fresh or d < earliest_fresh:
                submission_calendar[d] = int(cnt)
    for d, cnt in fresh_calendar.items():
        submission_calendar[d] = cnt
    for c in contests:
        if c.get("date") and c["date"] not in submission_calendar:
            submission_calendar[c["date"]] = 1

    return {
        "stats": {
            "username": username,
            "rating": rating,
            "highestRating": (
                int(high_match.group(1))
                if high_match
                else ex.get("highestRating", rating)
            ),
            "stars": f"{star_count}★" if star_count > 0 else ex.get("stars"),
            "globalRank": parse_rank(global_rank_match) or ex.get("globalRank"),
            "countryRank": parse_rank(country_rank_match) or ex.get("countryRank"),
            "solvedCount": (
                int(solved_match.group(1))
                if solved_match
                else ex.get("solvedCount", 0)
            ),
            "solvedProblemCodes": (
                sorted(solved_codes) if solved_codes else ex.get("solvedProblemCodes")
            ),
            "submissionCalendar": submission_calendar,
            # Empty HTML (profile page rate-limited) keeps the badges we had.
            "badges": parse_codechef_badges(html) or ex.get("badges") or [],
            "recentAccepted": (
                recent_accepted if recent_accepted else ex.get("recentAccepted")
            ),
            "solvedByDate": merge_solved_history(
                ex.get("solvedByDate"),
                [
                    {
                        "id": r["problemCode"],
                        "title": r["problemCode"],
                        "url": f"https://www.codechef.com/problems/{r['problemCode']}",
                        "submissionUrl": r.get("url"),
                        "lang": r.get("lang"),
                        "timestamp": r.get("timestamp"),
                    }
                    for r in (recent_accepted or [])
                    if r.get("problemCode")
                ],
            ),
            "lastSyncedAt": (
                ex.get("lastSyncedAt") if partial_error else _utc_now_iso()
            ),
            "syncStatus": "error" if partial_error else "ok",
        },
        "contests": contests,
    }


async def _get_politely(
    client: httpx.AsyncClient, url: str, attempts: int = 3, max_wait_s: float = 6.0
) -> Any:
    """GET that backs off on HTTP 429 (using Retry-After when given).
    Returns the response, or the exception if the request itself failed."""
    res: Any = None
    for attempt in range(attempts):
        try:
            res = await client.get(url)
        except Exception as err:  # network error / timeout
            res = err
            if attempt == attempts - 1:
                return res
            await asyncio.sleep(1.5 * (attempt + 1))
            continue
        if res.status_code != 429 or attempt == attempts - 1:
            return res
        retry_after = res.headers.get("retry-after", "")
        wait = float(retry_after) if retry_after.isdigit() else 2.0 * (attempt + 1)
        await asyncio.sleep(min(wait, max_wait_s))
    return res


class CodeChefClient:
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
                    "rating": None,
                    "highestRating": None,
                    "stars": None,
                    "globalRank": None,
                    "countryRank": None,
                    "solvedCount": 0,
                    "lastSyncedAt": None,
                    "syncStatus": "error",
                    "lastError": LIVE_FETCH_OFF_MSG,
                },
                "contests": [],
            }

        headers = {
            "User-Agent": (
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
            ),
            "Accept": "text/html,application/xhtml+xml,application/json",
        }
        enc = quote(username, safe="")
        # CodeChef rate-limits cloud IPs (HTTP 429) quickly, so requests are sent
        # one at a time, honour Retry-After, and a blocked profile page does not
        # throw away the recent-submissions data.
        async with httpx.AsyncClient(timeout=12.0, headers=headers) as client:
            profile_res = await _get_politely(client, f"https://www.codechef.com/users/{enc}")
            await asyncio.sleep(0.6)
            recent_res = await _get_politely(
                client, f"https://www.codechef.com/recent/user?user_handle={enc}&page=0"
            )

        recent_accepted: Optional[List[Dict[str, Any]]] = None
        recent_calendar: Optional[Dict[str, int]] = None
        if not isinstance(recent_res, Exception) and recent_res.status_code == 200:
            try:
                content = _strict_json_loads(recent_res.text).get("content")
                if content:
                    recent_accepted = parse_codechef_recent_submissions(content)
                    recent_calendar = parse_codechef_submission_calendar(content)
            except Exception:
                pass

        profile_error: Optional[str] = None
        if isinstance(profile_res, Exception):
            profile_error = f"CodeChef unreachable ({type(profile_res).__name__})"
        elif profile_res.status_code == 429:
            profile_error = (
                "CodeChef is rate-limiting the server (429). Try again in a few minutes"
            )
        elif profile_res.status_code == 404:
            raise RuntimeError(f'CodeChef user "{username}" not found')
        elif profile_res.status_code != 200:
            profile_error = f"CodeChef profile HTTP {profile_res.status_code}"

        if profile_error:
            # Nothing usable at all: let the sync keep the previous stats.
            if recent_accepted is None or not existing:
                if isinstance(profile_res, Exception):
                    raise profile_res
                raise RuntimeError(profile_error)
            # Profile blocked but recent activity arrived: update what we can.
            result = parse_codechef_profile_html(
                "",
                username,
                member_id,
                existing,
                recent_accepted,
                recent_calendar,
                partial_error=True,
            )
            result["stats"]["syncStatus"] = "error"
            result["stats"]["lastError"] = f"{profile_error}; rating and rank not refreshed"
            return result

        return parse_codechef_profile_html(
            profile_res.text, username, member_id, existing, recent_accepted, recent_calendar
        )

    async def fetch_contest_history(
        self, username: str, member_id: str, allow_live_fetch: bool
    ) -> List[Dict[str, Any]]:
        """Fetch only the profile HTML (all_rating) for lightweight contest syncs."""
        if not allow_live_fetch:
            return []
        headers = {
            "User-Agent": (
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
            ),
            "Accept": "text/html,application/xhtml+xml,application/json",
        }
        enc = quote(username, safe="")
        async with httpx.AsyncClient(timeout=12.0, headers=headers) as client:
            profile_res = await _get_politely(client, f"https://www.codechef.com/users/{enc}")
        if isinstance(profile_res, Exception):
            raise profile_res
        if profile_res.status_code == 429:
            # Avoid "HTTP 429" substring so SyncService does not retry-amplify rate limits.
            raise RuntimeError(
                "CodeChef is rate-limiting the server (429). Try again in a few minutes"
            )
        if profile_res.status_code == 404:
            raise RuntimeError(f'CodeChef user "{username}" not found')
        if profile_res.status_code != 200:
            raise RuntimeError(f"CodeChef profile HTTP {profile_res.status_code}")
        return parse_codechef_contests(profile_res.text, member_id)
