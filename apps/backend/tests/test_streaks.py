from __future__ import annotations

import unittest
from datetime import datetime, timedelta, timezone

from app.scoring import compute_club_scores
from app.streaks import current_streak


def _days_ago(n: int) -> str:
    return (datetime.now(timezone.utc).date() - timedelta(days=n)).isoformat()


def _calendar(*days: int) -> dict:
    return {"submissionCalendar": {_days_ago(d): 1 for d in days}}


class TestCurrentStreak(unittest.TestCase):
    def test_old_long_streak_is_not_current(self) -> None:
        # LeetCode reports the longest streak (90), which must not be used.
        profile = {"leetcode": {"currentStreak": 90, **_calendar(5, 6, 7, 8)}}
        self.assertEqual(current_streak(profile), 0)

    def test_combines_platforms(self) -> None:
        profile = {
            "leetcode": _calendar(0, 3),
            "codeforces": _calendar(1),
            "codechef": _calendar(2),
        }
        self.assertEqual(current_streak(profile), 4)

    def test_streak_survives_until_end_of_today(self) -> None:
        self.assertEqual(current_streak({"codeforces": _calendar(1, 2)}), 2)

    def test_ignores_days_without_submissions_and_missing_profiles(self) -> None:
        self.assertEqual(
            current_streak({"leetcode": {"submissionCalendar": {_days_ago(0): 0}}}), 0
        )
        self.assertEqual(current_streak(None), 0)

    def test_uses_saved_streak_without_a_calendar(self) -> None:
        self.assertEqual(current_streak({"leetcode": {"currentStreak": 5}}), 5)

    def test_scores_use_the_real_streak(self) -> None:
        user = {"id": "m1"}
        profile = {"leetcode": {"currentStreak": 90, **_calendar(0, 1)}}
        scores = compute_club_scores([{"user": user, "profile": profile}])
        self.assertEqual(scores["m1"]["currentStreak"], 2)


if __name__ == "__main__":
    unittest.main()
