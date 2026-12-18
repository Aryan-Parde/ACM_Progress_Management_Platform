from __future__ import annotations

import unittest
from datetime import datetime, timedelta, timezone

from app.services import find_matching_submission_for_potd
from app.services.potd_auto_detect import PotdAutoDetectService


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


class _StubAutoDetectRepo:
    def __init__(self, potd_history, existing_subs):
        self._history = potd_history
        self.subs = existing_subs
        self.saved = None
        self.notifications = []

    async def get_potd_history(self):
        return self._history

    async def get_member_submissions(self, _member_id: str):
        return list(self.subs)

    async def get_member_by_id(self, member_id: str):
        return {"id": member_id, "name": "Test Member", "mentorId": "mentor-001"}

    async def save_member_submissions(self, _member_id: str, subs):
        self.subs = subs
        self.saved = subs

    async def create_notification(self, payload):
        self.notifications.append(payload)
        return payload


class TestPotdAutoDetectService(unittest.IsolatedAsyncioTestCase):
    async def test_auto_detect_verifies_on_time_and_upgrades_legacy_submitted(self) -> None:
        ist_now = datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)
        today_ist = ist_now.strftime("%Y-%m-%d")
        yesterday_ist = (ist_now - timedelta(days=1)).strftime("%Y-%m-%d")
        next_day = (ist_now + timedelta(days=1)).strftime("%Y-%m-%d")
        sub_ts = int(datetime.now(timezone.utc).timestamp())

        history = [
            {
                "id": "POTD-TODAY",
                "date": today_ist,
                "title": "Two Sum",
                "platform": "LeetCode",
                "url": "https://leetcode.com/problems/two-sum/",
                "deadline": f"{next_day}T03:00:00",
                "status": "published",
            },
            {
                "id": "POTD-YEST",
                "date": yesterday_ist,
                "title": "Valid Anagram",
                "platform": "LeetCode",
                "url": "https://leetcode.com/problems/valid-anagram/",
                "deadline": f"{today_ist}T03:00:00",
                "status": "published",
            },
        ]
        legacy_subs = [
            {
                "id": "sub-legacy",
                "potdId": "POTD-YEST",
                "date": yesterday_ist,
                "memberId": "m-1",
                "potdTitle": "Valid Anagram",
                "status": "Submitted",
                "autoDetected": True,
                "detectedPlatform": "LeetCode",
                "submissionId": "999",
            }
        ]
        repo = _StubAutoDetectRepo(history, legacy_subs)
        svc = PotdAutoDetectService(repo)  # type: ignore[arg-type]
        profile = {
            "leetcode": {
                "recentSubmissions": [
                    {
                        "id": "1001",
                        "title": "Two Sum",
                        "titleSlug": "two-sum",
                        "timestamp": str(sub_ts),
                        "lang": "python3",
                    }
                ]
            }
        }

        res = await svc.detect_for_member("m-1", profile)
        by_potd = {s["potdId"]: s for s in repo.saved or []}
        self.assertEqual(by_potd["POTD-TODAY"]["status"], "Verified")
        self.assertEqual(by_potd["POTD-TODAY"]["verifiedBy"], "system:auto-detect")
        self.assertEqual(by_potd["POTD-YEST"]["status"], "Verified")
        self.assertEqual(by_potd["POTD-YEST"]["verifiedBy"], "system:auto-detect")
        self.assertEqual(len(res["detected"]), 2)
