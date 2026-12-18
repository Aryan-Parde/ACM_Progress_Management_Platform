from __future__ import annotations

from datetime import datetime, timedelta, timezone
import unittest

from app.scoring import compute_club_scores
from app.services.leaderboard_service import (
    LeaderboardService,
    _compute_overall_streak,
    _compute_potd_streak,
)


class _FakeRepo:
    async def get_members(self):
        return [
            {
                "id": "m1",
                "name": "High Rating",
                "branch": "CSE",
                "academicYear": "1st Year",
                "status": "active",
            },
            {
                "id": "m2",
                "name": "More Solved",
                "branch": "IT",
                "academicYear": "2nd Year",
                "status": "active",
            },
            {
                "id": "m3",
                "name": "Third Year",
                "branch": "ENTC",
                "academicYear": "3rd Year",
                "status": "active",
            },
        ]

    async def get_mentors(self):
        return []

    async def get_ranked_users(self):
        return await self.get_members()

    async def get_potd_history(self):
        return [
            {"id": "POTD-3", "date": "2026-12-03", "status": "published"},
            {"id": "POTD-2", "date": "2026-12-02", "status": "published"},
            {"id": "POTD-1", "date": "2026-12-01", "status": "published"},
        ]

    async def get_platform_settings(self):
        return {}

    async def get_cp_profile(self, member_id: str):
        if member_id == "m1":
            return {
                "leetcode": {"username": "m1_lc", "contestRating": 2000, "totalSolved": 100},
                "codeforces": {"handle": "m1_cf", "rating": 1800, "solvedCount": 80},
                "codechef": {"username": "m1_cc", "rating": 1900, "solvedCount": 40},
            }
        if member_id == "m3":
            return {
                "leetcode": {"username": "m3_lc", "contestRating": 1700, "totalSolved": 250},
                "codeforces": {"handle": "m3_cf", "rating": 1500, "solvedCount": 180},
                "codechef": {"username": "m3_cc", "rating": 1600, "solvedCount": 90},
            }
        return {
            "leetcode": {"username": "m2_lc", "contestRating": 1500, "totalSolved": 500},
            "codeforces": {"handle": "m2_cf", "rating": 1300, "solvedCount": 400},
            "codechef": {"username": "m2_cc", "rating": 1400, "solvedCount": 200},
        }

    async def get_member_submissions(self, member_id: str):
        if member_id == "m1":
            return [
                {"potdId": "POTD-3", "date": "2026-12-03", "status": "Verified"},
                {"potdId": "POTD-2", "date": "2026-12-02", "status": "Verified"},
            ]
        if member_id == "m2":
            return [
                {"potdId": "POTD-3", "date": "2026-12-03", "status": "Verified"},
                {"potdId": "POTD-1", "date": "2026-12-01", "status": "Verified"},
            ]
        return []

    async def get_member_snapshots(self, _member_id: str):
        return []

    async def get_all_cp_profiles_map(self):
        return {
            m["id"]: await self.get_cp_profile(m["id"])
            for m in await self.get_members()
        }

    async def get_all_submissions_by_member(self):
        return {
            m["id"]: await self.get_member_submissions(m["id"])
            for m in await self.get_members()
        }

    async def get_all_snapshots_by_member(self):
        return {
            m["id"]: await self.get_member_snapshots(m["id"])
            for m in await self.get_members()
        }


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


class TestLeaderboardPlatformSort(unittest.IsolatedAsyncioTestCase):
    async def test_platform_leaderboard_sort_by_rating_or_solved(self) -> None:
        svc = LeaderboardService(_FakeRepo())  # type: ignore[arg-type]
        for platform in ("leetcode", "codeforces", "codechef"):
            by_rating = await svc.get_leaderboard(platform, sort_by="rating")
            self.assertEqual(by_rating["sortBy"], "rating")
            self.assertEqual(
                [e["memberId"] for e in by_rating["entries"]], ["m1", "m3", "m2"]
            )

            by_solved = await svc.get_leaderboard(platform, sort_by="solved")
            self.assertEqual(by_solved["sortBy"], "solved")
            self.assertEqual(
                [e["memberId"] for e in by_solved["entries"]], ["m2", "m3", "m1"]
            )

    async def test_leaderboard_year_filter_re_ranks(self) -> None:
        svc = LeaderboardService(_FakeRepo())  # type: ignore[arg-type]
        first = await svc.get_leaderboard("leetcode", year_filter="1st")
        self.assertEqual(first["year"], "1st")
        self.assertEqual([e["memberId"] for e in first["entries"]], ["m1"])
        self.assertEqual(first["entries"][0]["rank"], 1)

        second = await svc.get_leaderboard("acm-overall", year_filter="second")
        self.assertEqual(second["year"], "2nd")
        self.assertEqual([e["memberId"] for e in second["entries"]], ["m2"])
        self.assertEqual(second["entries"][0]["rank"], 1)

        third = await svc.get_leaderboard("codeforces", year_filter="3rd")
        self.assertEqual(third["year"], "3rd")
        self.assertEqual([e["memberId"] for e in third["entries"]], ["m3"])
        self.assertEqual(third["entries"][0]["rank"], 1)

    async def test_explicit_profile_year_overrides_academic_year_on_leaderboard(self) -> None:
        repo = _FakeRepo()
        # Simulate member with explicit year="4th" despite academicYear="2nd Year"
        repo._orig_get_members = repo.get_members

        async def _patched_members():
            rows = await repo._orig_get_members()
            return [{**r, "year": "4th"} if r["id"] == "m2" else r for r in rows]

        repo.get_members = _patched_members  # type: ignore[method-assign]
        svc = LeaderboardService(repo)  # type: ignore[arg-type]

        fourth = await svc.get_leaderboard("acm-overall", year_filter="4th")
        self.assertEqual(fourth["year"], "4th")
        self.assertEqual([e["memberId"] for e in fourth["entries"]], ["m2"])
        self.assertEqual(fourth["entries"][0]["year"], "4th")
        self.assertEqual(fourth["entries"][0]["yearOfStudy"], "4th")

        second = await svc.get_leaderboard("acm-overall", year_filter="2nd")
        self.assertEqual(second["entries"], [])

    async def test_acm_potd_streak_calculation(self) -> None:
        svc = LeaderboardService(_FakeRepo())  # type: ignore[arg-type]
        potd_lb = await svc.get_leaderboard("acm-potd")
        by_id = {e["memberId"]: e for e in potd_lb["entries"]}
        self.assertEqual(by_id["m1"]["potdsVerified"], 2)
        self.assertEqual(by_id["m1"]["potdStreak"], 2)
        self.assertEqual(by_id["m2"]["potdsVerified"], 2)
        self.assertEqual(by_id["m2"]["potdStreak"], 1)
        self.assertEqual(by_id["m3"]["potdStreak"], 0)
        self.assertEqual([e["memberId"] for e in potd_lb["entries"]], ["m1", "m2", "m3"])

    def test_overall_streak_combines_platforms(self) -> None:
        today = datetime.now(timezone.utc).date()
        d0 = today.strftime("%Y-%m-%d")
        d1 = (today - timedelta(days=1)).strftime("%Y-%m-%d")
        d2 = (today - timedelta(days=2)).strftime("%Y-%m-%d")
        streak = _compute_overall_streak(
            {
                "leetcode": {"submissionCalendar": {d0: 1}},
                "codeforces": {"submissionCalendar": {d1: 2}},
                "codechef": {"submissionCalendar": {d2: 1}},
            },
            [],
        )
        self.assertEqual(streak, 3)

    def test_potd_streak_uses_ist_date_and_ignores_unsolved_today(self) -> None:
        ist_now = datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)
        today_ist = ist_now.strftime("%Y-%m-%d")
        yesterday_ist = (ist_now - timedelta(days=1)).strftime("%Y-%m-%d")
        day_before_ist = (ist_now - timedelta(days=2)).strftime("%Y-%m-%d")
        tomorrow_ist = (ist_now + timedelta(days=1)).strftime("%Y-%m-%d")

        history = [
            {"id": "POTD-TOM", "date": tomorrow_ist, "status": "published"},
            {"id": "POTD-TOD", "date": today_ist, "status": "published"},
            {"id": "POTD-YES", "date": yesterday_ist, "status": "published"},
            {"id": "POTD-PRE", "date": day_before_ist, "status": "published"},
        ]
        # Before today's POTD is verified, yesterday + day before give a 2-day streak
        before_subs = [
            {"potdId": "POTD-YES", "date": yesterday_ist, "status": "Verified"},
            {"potdId": "POTD-PRE", "date": day_before_ist, "status": "Verified"},
        ]
        self.assertEqual(_compute_potd_streak(before_subs, history), 2)

        # Once today's POTD is verified, streak increments to 3
        after_subs = [
            {"potdId": "POTD-TOD", "date": today_ist, "status": "Verified"},
            *before_subs,
        ]
        self.assertEqual(_compute_potd_streak(after_subs, history), 3)

        # Legacy auto-detected submissions still stored as "Submitted" also count immediately
        legacy_auto_subs = [
            {
                "potdId": "POTD-TOD",
                "date": today_ist,
                "status": "Submitted",
                "autoDetected": True,
            },
            *before_subs,
        ]
        self.assertEqual(_compute_potd_streak(legacy_auto_subs, history), 3)
