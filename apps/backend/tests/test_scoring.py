from __future__ import annotations

import unittest

from app.scoring import compute_club_scores


class TestScoring(unittest.TestCase):
    def test_compute_club_scores_normalization(self) -> None:
        scores = compute_club_scores(
            [
                {
                    "user": {"id": "m1"},
                    "profile": {
                        "leetcode": {
                            "totalSolved": 200,
                            "easySolved": 80,
                            "mediumSolved": 90,
                            "hardSolved": 30,
                            "contestRating": 1900,
                            "contestsAttended": 12,
                            "activeDays": 100,
                            "currentStreak": 20,
                        }
                    },
                    "submissions": [{"status": "Verified"}, {"status": "Verified"}],
                    "snapshots": [],
                    "totalPublishedPotds": 2,
                },
                {
                    "user": {"id": "m2"},
                    "profile": {
                        "leetcode": {
                            "totalSolved": 50,
                            "easySolved": 40,
                            "mediumSolved": 10,
                            "hardSolved": 0,
                            "contestRating": 1400,
                            "contestsAttended": 2,
                            "activeDays": 15,
                            "currentStreak": 3,
                        }
                    },
                    "submissions": [{"status": "Late"}],
                    "snapshots": [],
                    "totalPublishedPotds": 2,
                },
            ]
        )

        self.assertEqual(scores["m1"]["P"], 100.0)
        self.assertEqual(scores["m1"]["A"], 100.0)
        self.assertGreater(scores["m1"]["acmScore"], scores["m2"]["acmScore"])
        self.assertEqual(scores["m2"]["A"], 25.0)
