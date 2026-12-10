"""Per-day history of solved problems, kept on each platform's profile stats.

Platforms only expose a short list of recent accepted submissions (LeetCode: 20,
CodeChef: a handful), so every sync merges what it sees into the stored history
instead of replacing it. Shape:

    solvedByDate = {
        "2026-12-03": [
            {"id": "1775-B", "title": "Gardener and the Array", "url": "...",
             "difficulty": "Medium" | None, "rating": 1300 | None,
             "tags": ["greedy"], "lang": "C++", "timestamp": 1796322391},
        ],
    }
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Optional

KEEP_DAYS = 400


def utc_date(ts: Any) -> Optional[str]:
    try:
        return datetime.fromtimestamp(int(ts), tz=timezone.utc).strftime("%Y-%m-%d")
    except (TypeError, ValueError, OverflowError, OSError):
        return None


def merge_solved_history(
    existing: Optional[Dict[str, List[Dict[str, Any]]]],
    entries: Iterable[Dict[str, Any]],
    keep_days: int = KEEP_DAYS,
) -> Dict[str, List[Dict[str, Any]]]:
    """Add `entries` (each with "timestamp" and "id") to the stored history.

    A problem counts once per day; a newer copy of the same entry wins so fresh
    details (difficulty, tags) fill in older records.
    """
    history: Dict[str, Dict[str, Dict[str, Any]]] = {}
    for date, items in (existing or {}).items():
        if isinstance(items, list):
            history[date] = {str(i.get("id")): i for i in items if isinstance(i, dict)}

    for entry in entries:
        date = utc_date(entry.get("timestamp"))
        if not date or entry.get("id") in (None, ""):
            continue
        day = history.setdefault(date, {})
        key = str(entry["id"])
        prev = day.get(key) or {}
        merged = {**prev, **{k: v for k, v in entry.items() if v not in (None, [], "")}}
        # Keep the earliest accepted time of the day for that problem.
        if prev.get("timestamp") and entry.get("timestamp"):
            merged["timestamp"] = min(int(prev["timestamp"]), int(entry["timestamp"]))
        day[key] = merged

    cutoff = (datetime.now(timezone.utc) - timedelta(days=keep_days)).strftime("%Y-%m-%d")
    return {
        date: sorted(day.values(), key=lambda i: int(i.get("timestamp") or 0))
        for date, day in sorted(history.items())
        if date >= cutoff and day
    }
