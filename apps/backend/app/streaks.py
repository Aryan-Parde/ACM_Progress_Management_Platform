"""Current streaks, worked out from the synced activity calendars.

They are computed when read rather than stored, because a stored streak goes
stale as soon as a day passes without activity.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, Optional, Set

PLATFORMS = ("leetcode", "codeforces", "codechef")


def streak_ending_now(active_dates: Iterable[str]) -> int:
    """Consecutive active days ending today or yesterday (UTC)."""
    dates = set(active_dates)
    day = datetime.now(timezone.utc).date()
    if day.isoformat() not in dates:
        day -= timedelta(days=1)
    streak = 0
    while day.isoformat() in dates:
        streak += 1
        day -= timedelta(days=1)
    return streak


def active_dates(profile: Optional[Dict[str, Any]]) -> Set[str]:
    """Days (YYYY-MM-DD) with a submission on LeetCode, Codeforces or CodeChef."""
    return {
        date
        for key in PLATFORMS
        for date, count in (
            ((profile or {}).get(key) or {}).get("submissionCalendar") or {}
        ).items()
        if int(count or 0) > 0
    }


def current_streak(profile: Optional[Dict[str, Any]]) -> int:
    """Current streak across all platforms.

    Falls back to the streak saved at the last sync when no calendar is stored.
    """
    dates = active_dates(profile)
    if dates:
        return streak_ending_now(dates)
    return int(((profile or {}).get("leetcode") or {}).get("currentStreak") or 0)
