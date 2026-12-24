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
    def test_staff_scores_skip_potd_and_weight_rating_first(self) -> None:
        scores = compute_club_scores(
            [
                {
                    # Core staff: high rating, moderate solves, no POTD duty.
                    "user": {"id": "core-1", "role": "core"},
                    "profile": {
                        "leetcode": {
                            "totalSolved": 100,
                            "easySolved": 100,
                            "mediumSolved": 0,
                            "hardSolved": 0,
                            "contestRating": 2000,
                            "contestsAttended": 0,
                            "activeDays": 50,
                            "currentStreak": 10,
                        }
                    },
                    "submissions": [],
                    "snapshots": [],
                    "totalPublishedPotds": 4,
                },
                {
                    # Member anchor: heavier weighted solves so staff P < 100.
                    "user": {"id": "mem-1", "role": "member"},
                    "profile": {
                        "leetcode": {
                            "totalSolved": 200,
                            "easySolved": 0,
                            "mediumSolved": 0,
                            "hardSolved": 200,
                            "contestRating": 0,
                            "contestsAttended": 0,
                            "activeDays": 0,
                            "currentStreak": 0,
                        }
                    },
                    "submissions": [
                        {"status": "Verified"},
                        {"status": "Late"},
                    ],
                    "snapshots": [],
                    "totalPublishedPotds": 4,
                },
            ]
        )

        staff = scores["core-1"]
        member = scores["mem-1"]
        # Staff rows carry no POTD component at all.
        self.assertIsNone(staff["A"])
        # Staff rating component uses the absolute scale incl. attendance
        # bonus: LC 2000 -> (2000 - 1200) / 1000 * 100 = 80 peak, ×0.75.
        self.assertEqual(staff["C"], 60.0)
        # Staff P is solved-volume-based: 100 weighted / 700 club max.
        self.assertEqual(staff["P"], round(100.0 / 700.0 * 100.0, 2))
        # Staff D stays the consistency scale: 10*2.5 + 50*0.45 = 47.5.
        self.assertEqual(staff["D"], 47.5)
        # Overall = 0.5*80 + 0.3*P + 0.2*47.5 with no A term.
        self.assertEqual(
            staff["acmScore"],
            round(0.5 * staff["C"] + 0.3 * staff["P"] + 0.2 * staff["D"], 2),
        )
        # Members keep the POTD-inclusive formula: (1 + 0.5) / 4 -> 37.5.
        self.assertEqual(member["A"], 37.5)

    def test_also_member_staff_keeps_member_formula(self) -> None:
        scores = compute_club_scores(
            [
                {
                    "user": {"id": "mentor-1", "role": "mentor", "alsoMember": True},
                    "profile": {
                        "leetcode": {
                            "totalSolved": 10,
                            "easySolved": 10,
                            "mediumSolved": 0,
                            "hardSolved": 0,
                            "contestRating": 0,
                            "contestsAttended": 0,
                            "activeDays": 0,
                            "currentStreak": 0,
                        }
                    },
                    "submissions": [{"status": "Verified"}],
                    "snapshots": [],
                    "totalPublishedPotds": 2,
                }
            ]
        )
        # A participating member flagged alsoMember is scored like a member.
        self.assertEqual(scores["mentor-1"]["A"], 50.0)

    def test_potd_component_only_for_first_year_rows(self) -> None:
        def _row(uid, year):
            return {
                "user": {"id": uid, "role": "member"},
                "yearOfStudy": year,
                "profile": {
                    "leetcode": {
                        "totalSolved": 120,
                        "easySolved": 120,
                        "mediumSolved": 0,
                        "hardSolved": 0,
                        "contestRating": 1500,
                        "contestsAttended": 4,
                        "activeDays": 20,
                        "currentStreak": 2,
                    }
                },
                "submissions": [{"status": "Verified"}],
                "snapshots": [],
                "totalPublishedPotds": 2,
            }

        scores = compute_club_scores(
            [_row("fy-1", "1st"), _row("sy-1", "2nd"), _row("ty-1", "3rd")]
        )
        # 1st-year member rows keep the POTD component: 1 verified of 2.
        self.assertEqual(scores["fy-1"]["A"], 50.0)
        # Senior member rows never carry a POTD score, matching staff rows.
        self.assertIsNone(scores["sy-1"]["A"])
        self.assertIsNone(scores["ty-1"]["A"])
        # Identical stats therefore score identically across senior years.
        self.assertEqual(scores["sy-1"]["acmScore"], scores["ty-1"]["acmScore"])
        # And a senior row uses the no-POTD rating-first weights.
        sy = scores["sy-1"]
        self.assertEqual(
            sy["acmScore"],
            round(0.5 * sy["C"] + 0.3 * sy["P"] + 0.2 * sy["D"], 2),
        )

    def test_problem_component_tracks_weighted_solve_volume(self) -> None:
        scores = compute_club_scores(
            [
                {
                    "user": {"id": "many", "role": "member"},
                    "yearOfStudy": "1st",
                    "profile": {
                        "leetcode": {
                            "totalSolved": 400,
                            "easySolved": 0,
                            "mediumSolved": 0,
                            "hardSolved": 400,
                            "contestRating": 0,
                            "contestsAttended": 0,
                            "activeDays": 0,
                            "currentStreak": 0,
                        }
                    },
                    "submissions": [],
                    "snapshots": [],
                    "totalPublishedPotds": 1,
                },
                {
                    "user": {"id": "few", "role": "member"},
                    "yearOfStudy": "1st",
                    "profile": {
                        "leetcode": {
                            "totalSolved": 50,
                            "easySolved": 0,
                            "mediumSolved": 0,
                            "hardSolved": 50,
                            "contestRating": 0,
                            "contestsAttended": 0,
                            "activeDays": 0,
                            "currentStreak": 0,
                        }
                    },
                    "submissions": [],
                    # A large solve-count increase inside snapshots must not
                    # inflate this row past the heavier solver any more.
                    "snapshots": [
                        {"date": "2026-12-01", "totalSolvedAllPlatforms": 0},
                        {"date": "2026-12-24", "totalSolvedAllPlatforms": 50},
                    ],
                    "totalPublishedPotds": 1,
                },
            ]
        )
        self.assertEqual(scores["many"]["P"], 100.0)
        self.assertEqual(scores["few"]["P"], round(50 * 3.5 / (400 * 3.5) * 100.0, 2))
        self.assertGreater(scores["many"]["acmScore"], scores["few"]["acmScore"])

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

    async def test_overall_board_limits_potd_component_to_first_years(self) -> None:
        svc = LeaderboardService(_FakeRepo())  # type: ignore[arg-type]
        overall = await svc.get_leaderboard("acm-overall")
        by_id = {e["memberId"]: e for e in overall["entries"]}
        # m1 is the 1st year: the POTD component applies.
        self.assertIsNotNone(by_id["m1"]["components"]["A"])
        # m2/m3 are 2nd/3rd years: no POTD score on their rows.
        self.assertIsNone(by_id["m2"]["components"]["A"])
        self.assertIsNone(by_id["m3"]["components"]["A"])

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
