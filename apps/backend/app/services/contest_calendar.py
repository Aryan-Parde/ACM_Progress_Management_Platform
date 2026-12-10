from __future__ import annotations

import asyncio
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set

import httpx

from .data_repository import DataRepository

CACHE_TTL_MS = 5 * 60 * 1000
# Upcoming contests change rarely; one live fetch per 30 minutes is plenty.
LIVE_REDIS_TTL_SEC = 30 * 60
FETCH_TIMEOUT_SEC = 3.5


def _ms_to_iso(ms: float) -> str:
    return (
        datetime.fromtimestamp(ms / 1000.0, tz=timezone.utc)
        .isoformat()
        .replace("+00:00", "Z")
    )


def _iso_to_ms(val: str) -> float:
    return datetime.fromisoformat(val.replace("Z", "+00:00")).timestamp() * 1000.0


async def _fetch_codeforces_upcoming() -> List[Dict[str, Any]]:
    async with httpx.AsyncClient(timeout=FETCH_TIMEOUT_SEC) as client:
        res = await client.get("https://codeforces.com/api/contest.list?gym=false")
    if res.status_code >= 400:
        return []
    data = res.json()
    if data.get("status") != "OK" or not isinstance(data.get("result"), list):
        return []
    before = [
        c
        for c in data["result"]
        if c.get("phase") == "BEFORE" and isinstance(c.get("startTimeSeconds"), (int, float))
    ][:20]
    events = []
    for c in before:
        start_ms = c["startTimeSeconds"] * 1000.0
        dur_min = round((c.get("durationSeconds") or 7200) / 60.0)
        events.append(
            {
                "id": f"cf-live-{c['id']}",
                "platform": "Codeforces",
                "title": c["name"],
                "startTime": _ms_to_iso(start_ms),
                "endTime": _ms_to_iso(start_ms + dur_min * 60_000.0),
                "durationMinutes": dur_min,
                "url": f"https://codeforces.com/contest/{c['id']}",
                "source": "live",
            }
        )
    return events


async def _fetch_codechef_upcoming() -> List[Dict[str, Any]]:
    url = (
        "https://www.codechef.com/api/list/contests/all"
        "?sort_by=START&sorting_order=asc&offset=0&mode=all"
    )
    async with httpx.AsyncClient(timeout=FETCH_TIMEOUT_SEC) as client:
        res = await client.get(url)
    if res.status_code >= 400:
        return []
    data = res.json()
    future = data.get("future_contests")
    if not isinstance(future, list):
        return []
    events = []
    for c in future[:15]:
        start_ms = _iso_to_ms(c["contest_start_date_iso"])
        try:
            dur_min = int(c.get("contest_duration") or 120)
        except (TypeError, ValueError):
            dur_min = 120
        end_iso = (
            _ms_to_iso(_iso_to_ms(c["contest_end_date_iso"]))
            if c.get("contest_end_date_iso")
            else _ms_to_iso(start_ms + dur_min * 60_000.0)
        )
        events.append(
            {
                "id": f"cc-live-{c['contest_code']}",
                "platform": "CodeChef",
                "title": c["contest_name"],
                "startTime": _ms_to_iso(start_ms),
                "endTime": end_iso,
                "durationMinutes": dur_min,
                "url": f"https://www.codechef.com/{c['contest_code']}",
                "source": "live",
            }
        )
    return events


async def _fetch_leetcode_upcoming() -> List[Dict[str, Any]]:
    async with httpx.AsyncClient(timeout=FETCH_TIMEOUT_SEC) as client:
        res = await client.post(
            "https://leetcode.com/graphql",
            headers={"Content-Type": "application/json"},
            json={"query": "{ topTwoContests { title titleSlug startTime duration } }"},
        )
    if res.status_code >= 400:
        return []
    items = ((res.json().get("data") or {}).get("topTwoContests")) or []
    events = []
    for c in items:
        start_ms = c["startTime"] * 1000.0
        dur_min = round((c.get("duration") or 5400) / 60.0)
        events.append(
            {
                "id": f"lc-live-{c['titleSlug']}",
                "platform": "LeetCode",
                "title": c["title"],
                "startTime": _ms_to_iso(start_ms),
                "endTime": _ms_to_iso(start_ms + dur_min * 60_000.0),
                "durationMinutes": dur_min,
                "url": f"https://leetcode.com/contest/{c['titleSlug']}",
                "source": "live",
            }
        )
    return events


# Note: weekdayUtc uses JS Date.getUTCDay() convention (0=Sun .. 6=Sat)
RECURRING_RULES = [
    {
        "platform": "LeetCode",
        "weekdayUtc": 0,
        "hourUtc": 2,
        "minuteUtc": 30,
        "durationMinutes": 90,
        "everyTwoWeeks": False,
        "baseNumber": 531,
        "anchorDateIso": "2026-12-06",
        "prefix": "LeetCode Weekly Contest ",
        "url": "https://leetcode.com/contest/",
    },
    {
        "platform": "LeetCode",
        "weekdayUtc": 6,
        "hourUtc": 14,
        "minuteUtc": 30,
        "durationMinutes": 90,
        "everyTwoWeeks": True,
        "anchorWeekIso": "2026-12-12",
        "baseNumber": 196,
        "anchorDateIso": "2026-12-12",
        "prefix": "LeetCode Biweekly Contest ",
        "url": "https://leetcode.com/contest/",
    },
    {
        "platform": "CodeChef",
        "weekdayUtc": 3,
        "hourUtc": 14,
        "minuteUtc": 30,
        "durationMinutes": 120,
        "everyTwoWeeks": False,
        "baseNumber": 268,
        "anchorDateIso": "2026-12-09",
        "prefix": "CodeChef Starters ",
        "url": "https://www.codechef.com/contests",
    },
    {
        "platform": "AtCoder",
        "weekdayUtc": 6,
        "hourUtc": 12,
        "minuteUtc": 0,
        "durationMinutes": 100,
        "everyTwoWeeks": False,
        "baseNumber": 486,
        "anchorDateIso": "2026-12-12",
        "prefix": "AtCoder Beginner Contest ",
        "url": "https://atcoder.jp/contests",
    },
]


def _js_utc_day(dt: datetime) -> int:
    # Python weekday(): Mon=0..Sun=6 -> JS getUTCDay(): Sun=0..Sat=6
    return (dt.weekday() + 1) % 7


def _build_recurring_events(
    missing_platforms: Set[str], now_ms: float, weeks_ahead: int = 8
) -> List[Dict[str, Any]]:
    events: List[Dict[str, Any]] = []
    start_day = datetime.fromtimestamp(now_ms / 1000.0, tz=timezone.utc).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    total_days = weeks_ahead * 7

    for rule in RECURRING_RULES:
        if rule["platform"] not in missing_platforms:
            continue
        anchor_dt = datetime.fromisoformat(f"{rule['anchorDateIso']}T00:00:00+00:00")
        week_step_days = 14 if rule["everyTwoWeeks"] else 7

        for d in range(total_days + 1):
            day = start_day + timedelta(days=d)
            if _js_utc_day(day) != rule["weekdayUtc"]:
                continue
            if rule["everyTwoWeeks"] and rule.get("anchorWeekIso"):
                aw_dt = datetime.fromisoformat(f"{rule['anchorWeekIso']}T00:00:00+00:00")
                diff_days = round((day - aw_dt).total_seconds() / 86400.0)
                if diff_days % 14 != 0:
                    continue

            start_dt = day.replace(hour=rule["hourUtc"], minute=rule["minuteUtc"])
            start_ms = start_dt.timestamp() * 1000.0
            if start_ms + rule["durationMinutes"] * 60_000.0 < now_ms:
                continue

            offset_idx = round((day - anchor_dt).total_seconds() / (week_step_days * 86400.0))
            contest_no = rule["baseNumber"] + offset_idx
            date_iso = day.strftime("%Y-%m-%d")

            events.append(
                {
                    "id": f"{rule['platform'].lower()}-sched-{date_iso}-{rule['hourUtc']}",
                    "platform": rule["platform"],
                    "title": f"{rule['prefix']}{contest_no}",
                    "startTime": _ms_to_iso(start_ms),
                    "endTime": _ms_to_iso(start_ms + rule["durationMinutes"] * 60_000.0),
                    "durationMinutes": rule["durationMinutes"],
                    "url": rule["url"],
                    "source": "schedule",
                }
            )

    if "Codeforces" in missing_platforms:
        for i, offset in enumerate([2, 6, 10, 15, 21, 28, 35, 42]):
            day = start_day + timedelta(days=offset)
            start_dt = day.replace(hour=14, minute=35)
            start_ms = start_dt.timestamp() * 1000.0
            if start_ms < now_ms:
                continue
            div_label = (
                "Div. 2" if i % 3 == 0 else ("Div. 3" if i % 3 == 1 else "Div. 1 + Div. 2")
            )
            events.append(
                {
                    "id": f"cf-sched-{day.strftime('%Y-%m-%d')}",
                    "platform": "Codeforces",
                    "title": f"Codeforces Round {1138 + i} ({div_label})",
                    "startTime": _ms_to_iso(start_ms),
                    "endTime": _ms_to_iso(start_ms + 120 * 60_000.0),
                    "durationMinutes": 120,
                    "url": "https://codeforces.com/contests",
                    "source": "schedule",
                }
            )

    return events


def _history_url(platform: str, contest_id: str) -> str:
    if platform == "Codeforces":
        return f"https://codeforces.com/contest/{contest_id}"
    if platform == "CodeChef":
        return f"https://www.codechef.com/{contest_id}"
    if platform == "AtCoder":
        return f"https://atcoder.jp/contests/{contest_id}"
    return "https://leetcode.com/contest/"


def _build_historical_events(contests: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    dedup: Dict[str, Dict[str, Any]] = {}
    valid = {"LeetCode", "Codeforces", "CodeChef", "AtCoder"}
    for c in contests:
        platform = c.get("platform")
        if platform not in valid:
            continue
        key = f"{platform}:{c['contestId']}:{c['date']}"
        if key in dedup:
            continue
        hour_utc = 2 if platform == "LeetCode" else 14
        min_utc = 35 if platform == "Codeforces" else 30
        dur = 90 if platform == "LeetCode" else 120
        try:
            start_ms = _iso_to_ms(f"{c['date']}T{hour_utc:02d}:{min_utc:02d}:00Z")
        except ValueError:
            continue
        dedup[key] = {
            "id": f"hist-{platform.lower()}-{c['contestId']}-{c['date']}",
            "platform": platform,
            "title": c["contestName"],
            "startTime": _ms_to_iso(start_ms),
            "endTime": _ms_to_iso(start_ms + dur * 60_000.0),
            "durationMinutes": dur,
            "url": _history_url(platform, c["contestId"]),
            "source": "history",
        }
    return list(dedup.values())


class ContestCalendarService:
    def __init__(
        self,
        repo: DataRepository,
        allow_live_fetch: bool,
        enable_cache: bool = True,
        redis_client: Any = None,
    ) -> None:
        self.repo = repo
        # Shared cache for the slow live fetches: survives serverless cold
        # starts, where the in-memory cache below starts empty every time.
        self.redis = redis_client
        self.allow_live_fetch = allow_live_fetch
        self.enable_cache = enable_cache
        self._cached: Optional[Dict[str, Any]] = None

    async def get_calendar_events(self, force_refresh: bool = False) -> Dict[str, Any]:
        now_ms = time.time() * 1000.0
        if (
            self.enable_cache
            and not force_refresh
            and self._cached
            and self._cached["expiresAt"] > now_ms
        ):
            return {
                "events": self._cached["events"],
                "liveEnabled": self.allow_live_fetch,
                "fetchedAt": _ms_to_iso(self._cached["expiresAt"] - CACHE_TTL_MS),
            }

        history_contests = await self.repo.get_contests()
        live_events: List[Dict[str, Any]] = []
        if self.allow_live_fetch:
            live_events = await self._get_live_events(force_refresh)

        covered = {e["platform"] for e in live_events}
        missing = {
            p
            for p in ("LeetCode", "Codeforces", "CodeChef", "AtCoder")
            if p not in covered
        }
        scheduled = _build_recurring_events(missing, now_ms, 8)
        historical = _build_historical_events(history_contests)

        combined = sorted(
            historical + live_events + scheduled,
            key=lambda e: _iso_to_ms(e["startTime"]),
        )
        if self.enable_cache:
            self._cached = {"expiresAt": now_ms + CACHE_TTL_MS, "events": combined}
        return {
            "events": combined,
            "liveEnabled": self.allow_live_fetch,
            "fetchedAt": _ms_to_iso(now_ms),
        }

    def _redis_ready(self) -> bool:
        return bool(self.enable_cache and self.redis is not None and self.redis.enabled)

    async def _get_live_events(self, force_refresh: bool) -> List[Dict[str, Any]]:
        key = self.redis.key("contests", "live-upcoming") if self._redis_ready() else None
        if key and not force_refresh:
            cached = await self.redis.get_json(key)
            if isinstance(cached, list):
                return cached

        results = await asyncio.gather(
            _fetch_codeforces_upcoming(),
            _fetch_codechef_upcoming(),
            _fetch_leetcode_upcoming(),
            return_exceptions=True,
        )
        live_events: List[Dict[str, Any]] = []
        for res in results:
            if isinstance(res, list):
                live_events.extend(res)

        if key and live_events:
            await self.redis.set_json(
                key, live_events, ttl_seconds=LIVE_REDIS_TTL_SEC, jitter=False
            )
        return live_events
