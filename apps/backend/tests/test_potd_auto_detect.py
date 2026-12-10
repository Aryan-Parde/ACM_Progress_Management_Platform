from __future__ import annotations

import unittest
from datetime import datetime, timezone

from app.services import find_matching_submission_for_potd


class TestPotdAutoDetect(unittest.TestCase):
    def test_matches_leetcode_codeforces_and_codechef(self) -> None:
        sub_ms = int(
            datetime.fromisoformat("2026-10-01T10:00:00+05:30").timestamp()
        )
        late_ms = int(
            datetime.fromisoformat("2026-10-02T01:00:00+05:30").timestamp()
        )

        profile = {
            "leetcode": {
                "recentSubmissions": [
                    {
                        "title": "Two Sum",
                        "titleSlug": "two-sum",
                        "timestamp": str(sub_ms),
                        "lang": "python3",
                    }
                ]
            },
            "codeforces": {
                "recentAccepted": [
                    {
                        "id": 555,
                        "contestId": 1900,
                        "index": "B",
                        "title": "Sample CF",
                        "timestamp": late_ms,
                        "lang": "GNU C++20",
                    }
                ]
            },
            "codechef": {
                "recentAccepted": [
                    {
                        "problemCode": "FLOW001",
                        "timestamp": sub_ms,
                        "lang": "CPP",
                    }
                ]
            },
        }

        lc_match = find_matching_submission_for_potd(
            {
                "id": "p1",
                "date": "2026-10-01",
                "title": "Two Sum",
                "platform": "LeetCode",
                "url": "https://leetcode.com/problems/two-sum/",
                "deadline": "2026-10-01T23:59:00",
            },
            profile,
        )
        self.assertIsNotNone(lc_match)
        assert lc_match is not None
        self.assertEqual(lc_match["platform"], "LeetCode")
        self.assertFalse(lc_match["isLate"])

        cf_match = find_matching_submission_for_potd(
            {
                "id": "p2",
                "date": "2026-10-01",
                "title": "Other Title",
                "platform": "Codeforces",
                "url": "https://codeforces.com/contest/1900/problem/B",
                "deadline": "2026-10-01T23:59:00",
            },
            profile,
        )
        self.assertIsNotNone(cf_match)
        assert cf_match is not None
        self.assertTrue(cf_match["isLate"])

        cc_match = find_matching_submission_for_potd(
            {
                "id": "p3",
                "date": "2026-10-01",
                "title": "Add Two Numbers",
                "platform": "CodeChef",
                "url": "https://www.codechef.com/problems/FLOW001",
                "deadline": "2026-10-01T23:59:00",
            },
            profile,
        )
        self.assertIsNotNone(cc_match)
        assert cc_match is not None
        self.assertEqual(cc_match["platform"], "CodeChef")
