from __future__ import annotations

import asyncio
import os
import shutil
import tempfile
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from app.config import AppConfig, GitHubConfig
from app.main import create_app
from app.services import DataRepository, LeaderboardService, SyncService
from app.services.sync_service import parse_contest_identifier
from app.storage import LocalFileStorageService


def _json_response(status_code: int, payload: dict) -> httpx.Response:
    return httpx.Response(
        status_code,
        json=payload,
        request=httpx.Request("GET", "https://codeforces.com/api/mock"),
    )


class TestTargetedContestSync(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_root = tempfile.mkdtemp(prefix="acm-codehub-sync-contests-")
        self.data_dir = os.path.join(self.tmp_root, "data")
        self.auth_dir = os.path.join(self.tmp_root, "auth")
        self.storage = LocalFileStorageService(self.data_dir, cache_ttl_ms=1000)
        self.repo = DataRepository(self.storage)

        async def seed() -> None:
            await self.storage.write(
                "users/core.json",
                [
                    {
                        "id": "core-001",
                        "name": "Core Lead",
                        "email": "core@acm.college.edu",
                        "role": "core",
                        "title": "Chair",
                        "branch": "CSE",
                        "academicYear": "2026",
                        "platforms": {"codeforces": "core_cf"},
                        "joinedAt": "2025-08-01",
                        "status": "active",
                    }
                ],
            )
            await self.storage.write(
                "users/mentors.json",
                [
                    {
                        "id": "mentor-001",
                        "name": "Mentor One",
                        "email": "mentor@acm.college.edu",
                        "role": "mentor",
                        "branch": "CSE",
                        "academicYear": "2026",
                        "platforms": {"leetcode": "mentor_lc"},
                        "specialization": ["DP"],
                        "maxCapacity": 15,
                        "joinedAt": "2025-08-01",
                        "status": "active",
                    }
                ],
            )
            await self.storage.write(
                "users/members/member-001.json",
                {
                    "id": "member-001",
                    "name": "Aarav",
                    "email": "aarav@college.edu",
                    "role": "member",
                    "branch": "CSE",
                    "academicYear": "1st Year",
                    "mentorId": "mentor-001",
                    "joinedAt": "2026-08-01",
                    "platforms": {
                        "codeforces": "Aarav_CF",
                        "leetcode": "aarav_lc",
                    },
                    "status": "active",
                    "emailVerified": True,
                },
            )
            # Pre-existing preliminary unrated Codeforces contest + unrelated date
            await self.repo.append_contests(
                [
                    {
                        "id": "cf-member-001-2050",
                        "memberId": "member-001",
                        "platform": "Codeforces",
                        "contestId": "2050",
                        "contestName": "Codeforces Round 991",
                        "date": "2026-12-14",
                        "rank": 510,
                        "ratingBefore": None,
                        "ratingAfter": None,
                        "ratingDelta": None,
                        "problemsSolved": 3,
                    },
                    {
                        "id": "lc-member-001-999",
                        "memberId": "member-001",
                        "platform": "LeetCode",
                        "contestId": "999",
                        "contestName": "Weekly Contest 400",
                        "date": "2026-12-01",
                        "rank": 200,
                        "ratingBefore": 1700,
                        "ratingAfter": 1740,
                        "ratingDelta": 40,
                        "problemsSolved": 3,
                    },
                ]
            )

        asyncio.run(seed())

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp_root, ignore_errors=True)

    def test_codeforces_batch_sync_by_date_and_id_merges_standings_and_ratings(self) -> None:
        sync_svc = SyncService(self.repo, LeaderboardService(self.repo), allow_live_cp_fetch=True)
        contest_ts = int(datetime(2026, 12, 14, 14, 35, tzinfo=timezone.utc).timestamp())

        async def mock_cf_get(_client: httpx.AsyncClient, url: str, **_kwargs):
            if "contest.list" in url:
                return _json_response(
                    200,
                    {
                        "status": "OK",
                        "result": [
                            {
                                "id": 2050,
                                "name": "Codeforces Round 991",
                                "phase": "FINISHED",
                                "startTimeSeconds": contest_ts,
                                "durationSeconds": 8100,
                            },
                            {
                                "id": 1999,
                                "name": "Older Round",
                                "phase": "FINISHED",
                                "startTimeSeconds": contest_ts - 86400 * 7,
                                "durationSeconds": 7200,
                            },
                        ],
                    },
                )
            if "contest.ratingChanges" in url:
                return _json_response(
                    200,
                    {
                        "status": "OK",
                        "result": [
                            {
                                "contestId": 2050,
                                "contestName": "Codeforces Round 991",
                                "handle": "aarav_cf",
                                "rank": 500,
                                "oldRating": 1400,
                                "newRating": 1455,
                                "ratingUpdateTimeSeconds": contest_ts + 9000,
                            }
                        ],
                    },
                )
            if "contest.standings" in url:
                return _json_response(
                    200,
                    {
                        "status": "OK",
                        "result": {
                            "contest": {
                                "id": 2050,
                                "name": "Codeforces Round 991",
                                "startTimeSeconds": contest_ts,
                            },
                            "rows": [
                                {
                                    "rank": 500,
                                    "party": {"members": [{"handle": "Aarav_CF"}]},
                                    "problemResults": [
                                        {"points": 500},
                                        {"points": 1000},
                                        {"points": 1200},
                                        {"points": 0},
                                    ],
                                },
                                {
                                    "rank": 800,
                                    "party": {"members": [{"handle": "core_cf"}]},
                                    "problemResults": [{"points": 500}, {"points": 0}],
                                },
                            ],
                        },
                    },
                )
            raise AssertionError(f"Unexpected URL: {url}")

        with patch.object(httpx.AsyncClient, "get", new=mock_cf_get):
            summary = asyncio.run(
                sync_svc.sync_contests(date_str="2026-12-14", platform="Codeforces")
            )

        self.assertTrue(summary["success"])
        self.assertEqual(summary["platformsSynced"], ["Codeforces"])
        self.assertEqual(summary["syncedContestsCount"], 1)
        self.assertEqual(summary["participantsRecorded"], 2)

        contests = asyncio.run(self.repo.get_contests())
        by_id = {c["id"]: c for c in contests}
        # Upgraded existing unrated record with ratingChanges + standings problemsSolved
        self.assertEqual(by_id["cf-member-001-2050"]["ratingAfter"], 1455)
        self.assertEqual(by_id["cf-member-001-2050"]["ratingDelta"], 55)
        self.assertEqual(by_id["cf-member-001-2050"]["problemsSolved"], 3)
        # Included core user from standings even without ratingChanges entry
        self.assertEqual(by_id["cf-core-001-2050"]["problemsSolved"], 1)
        self.assertIsNone(by_id["cf-core-001-2050"]["ratingAfter"])
        # Existing unrelated contest preserved; profiles & leaderboards NOT written
        self.assertIn("lc-member-001-999", by_id)
        self.assertIsNone(asyncio.run(self.repo.get_cp_profile("member-001")))
        self.assertFalse(asyncio.run(self.storage.exists("statistics/leaderboards.json")))

    def test_leetcode_sync_contests_filters_to_target_date(self) -> None:
        sync_svc = SyncService(self.repo, LeaderboardService(self.repo), allow_live_cp_fetch=True)
        ts_target = int(datetime(2026, 12, 15, 2, 30, tzinfo=timezone.utc).timestamp())
        ts_other = int(datetime(2026, 12, 8, 2, 30, tzinfo=timezone.utc).timestamp())

        async def mock_lc_post(_client: httpx.AsyncClient, _url: str, json: dict, **_kwargs):
            username = json["variables"]["username"]
            if username == "aarav_lc":
                return _json_response(
                    200,
                    {
                        "data": {
                            "userContestRankingHistory": [
                                {
                                    "attended": True,
                                    "rating": 1740,
                                    "ranking": 200,
                                    "problemsSolved": 3,
                                    "contest": {"title": "Weekly 400", "startTime": ts_other},
                                },
                                {
                                    "attended": True,
                                    "rating": 1805,
                                    "ranking": 150,
                                    "problemsSolved": 4,
                                    "contest": {"title": "Weekly 401", "startTime": ts_target},
                                },
                            ]
                        }
                    },
                )
            return _json_response(200, {"data": {"userContestRankingHistory": []}})

        with patch.object(httpx.AsyncClient, "post", new=mock_lc_post):
            summary = asyncio.run(
                sync_svc.sync_contests(date_str="2026-12-15", platform="LeetCode")
            )

        self.assertTrue(summary["success"])
        self.assertEqual(summary["participantsRecorded"], 1)
        contests = asyncio.run(self.repo.get_contests("member-001"))
        ids = {c["id"] for c in contests}
        self.assertIn(f"lc-member-001-{ts_target}", ids)
        self.assertNotIn(f"lc-member-001-{ts_other}", ids)

    def test_sync_contests_endpoint_requires_core_role(self) -> None:
        cfg = AppConfig(
            port=4000,
            node_env="test",
            frontend_url="http://localhost:5173",
            jwt_secret="test-secret",
            storage_driver="local",
            data_dir=self.data_dir,
            auth_store_dir=self.auth_dir,
            github=GitHubConfig(token="", owner="", repo="", branch="main"),
            enable_cron=False,
            allow_live_cp_fetch=False,
        )
        app = create_app(config=cfg, storage=self.storage)
        with TestClient(app) as client:
            core_token = client.post(
                "/api/auth/login",
                json={"email": "core@acm.college.edu", "password": "CodeHub@123"},
            ).json()["token"]
            mentor_token = client.post(
                "/api/auth/login",
                json={"email": "mentor@acm.college.edu", "password": "CodeHub@123"},
            ).json()["token"]

            denied = client.post(
                "/api/admin/sync-contests",
                headers={"Authorization": f"Bearer {mentor_token}"},
                json={"date": "2026-12-14", "platform": "Codeforces", "contestId": "2050"},
            )
            self.assertEqual(denied.status_code, 403)

            ok = client.post(
                "/api/admin/sync-contests",
                headers={"Authorization": f"Bearer {core_token}"},
                json={"date": "2026-12-14", "platform": "Codeforces", "contestId": "2050"},
            )
            self.assertEqual(ok.status_code, 200, ok.text)
            body = ok.json()
            self.assertTrue(body["success"])
            self.assertEqual(body["platform"], "Codeforces")
            self.assertEqual(body["contestId"], "2050")

    def test_parse_contest_identifier_urls_and_slugs(self) -> None:
        self.assertEqual(
            parse_contest_identifier("https://codeforces.com/contest/2050/standings"),
            ("Codeforces", "2050", None),
        )
        self.assertEqual(
            parse_contest_identifier("https://leetcode.com/contest/weekly-contest-428/"),
            ("LeetCode", None, "weekly-contest-428"),
        )
        self.assertEqual(
            parse_contest_identifier("weekly-contest-428"),
            ("LeetCode", None, "weekly-contest-428"),
        )
        self.assertEqual(
            parse_contest_identifier("https://www.codechef.com/START164?itm=1"),
            ("CodeChef", "START164", None),
        )
        self.assertEqual(
            parse_contest_identifier("2050"),
            (None, "2050", None),
        )

    def test_leetcode_sync_by_url_and_codechef_by_url_with_division(self) -> None:
        sync_svc = SyncService(self.repo, LeaderboardService(self.repo), allow_live_cp_fetch=True)
        ts_401 = int(datetime(2026, 12, 15, 2, 30, tzinfo=timezone.utc).timestamp())
        ts_400 = int(datetime(2026, 12, 8, 2, 30, tzinfo=timezone.utc).timestamp())

        async def mock_lc_post(_client: httpx.AsyncClient, _url: str, json: dict, **_kwargs):
            if json["variables"]["username"] == "aarav_lc":
                return _json_response(
                    200,
                    {
                        "data": {
                            "userContestRankingHistory": [
                                {
                                    "attended": True,
                                    "rating": 1740,
                                    "ranking": 200,
                                    "problemsSolved": 3,
                                    "contest": {"title": "Weekly Contest 400", "startTime": ts_400},
                                },
                                {
                                    "attended": True,
                                    "rating": 1805,
                                    "ranking": 150,
                                    "problemsSolved": 4,
                                    "contest": {"title": "Weekly Contest 401", "startTime": ts_401},
                                },
                            ]
                        }
                    },
                )
            return _json_response(200, {"data": {"userContestRankingHistory": []}})

        with patch.object(httpx.AsyncClient, "post", new=mock_lc_post):
            summary = asyncio.run(
                sync_svc.sync_contests(
                    contest_id="https://leetcode.com/contest/weekly-contest-401/"
                )
            )

        self.assertTrue(summary["success"])
        self.assertEqual(summary["platform"], "LeetCode")
        self.assertEqual(summary["platformsSynced"], ["LeetCode"])
        self.assertEqual(summary["contestId"], "weekly-contest-401")
        self.assertEqual(summary["participantsRecorded"], 1)

        # Also check CodeChef URL matching division suffix (START164 -> START164D)
        async def add_cc_handle() -> None:
            m = await self.repo.get_member_by_id("member-001")
            assert m is not None
            await self.repo.save_member(
                {**m, "platforms": {**m["platforms"], "codechef": "aarav_cc"}}
            )

        asyncio.run(add_cc_handle())

        async def mock_cc_get(_client: httpx.AsyncClient, _url: str, **_kwargs):
            html = (
                '<script>var all_rating = ['
                '{"code":"START163D","name":"Starters 163","rating":"1400","rank":"210","end_date":"2026-12-04 22:00:00"},'
                '{"code":"START164D","name":"Starters 164","rating":"1465","rank":"120","end_date":"2026-12-11 22:00:00"}'
                '];</script>'
            )
            return httpx.Response(
                200,
                text=html,
                request=httpx.Request("GET", "https://www.codechef.com/users/aarav_cc"),
            )

        with patch.object(httpx.AsyncClient, "get", new=mock_cc_get):
            cc_summary = asyncio.run(
                sync_svc.sync_contests(contest_id="https://www.codechef.com/START164")
            )

        self.assertTrue(cc_summary["success"])
        self.assertEqual(cc_summary["platform"], "CodeChef")
        self.assertEqual(cc_summary["contestId"], "START164")
        self.assertEqual(cc_summary["participantsRecorded"], 1)
        cc_ids = {c["id"] for c in asyncio.run(self.repo.get_contests("member-001"))}
        self.assertIn("cc-member-001-START164D", cc_ids)
        self.assertNotIn("cc-member-001-START163D", cc_ids)
