from __future__ import annotations

import asyncio
import os
import shutil
import tempfile
import unittest
from datetime import datetime, timezone

from fastapi.testclient import TestClient

from app.config import AppConfig, GitHubConfig
from app.main import create_app
from app.services.leaderboard_service import year_of_study
from app.storage import LocalFileStorageService


class TestApiIntegration(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_root = tempfile.mkdtemp(prefix="acm-codehub-fastapi-")
        self.data_dir = os.path.join(self.tmp_root, "data")
        self.auth_dir = os.path.join(self.tmp_root, "auth")
        self.storage = LocalFileStorageService(self.data_dir, cache_ttl_ms=1000)

        today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        y, m, d = today.split("-")

        async def seed() -> None:
            await self.storage.write(
                "users/core.json",
                [
                    {
                        "id": "core-001",
                        "name": "Ananya Verma",
                        "email": "core@acm.college.edu",
                        "role": "core",
                        "title": "ACM Chair",
                        "branch": "CSE",
                        "academicYear": "2026",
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
                        "name": "Vikram Nair",
                        "email": "mentor.a@acm.college.edu",
                        "role": "mentor",
                        "branch": "CSE",
                        "academicYear": "2026",
                        "specialization": ["Graphs", "DP"],
                        "maxCapacity": 15,
                        "joinedAt": "2025-08-01",
                        "status": "active",
                    },
                    {
                        "id": "mentor-002",
                        "name": "Priya Iyer",
                        "email": "mentor.b@acm.college.edu",
                        "role": "mentor",
                        "branch": "IT",
                        "academicYear": "2026",
                        "specialization": ["Trees", "Greedy"],
                        "maxCapacity": 15,
                        "joinedAt": "2025-08-01",
                        "status": "active",
                    },
                ],
            )
            await self.storage.write(
                "users/members/member-001.json",
                {
                    "id": "member-001",
                    "name": "Aarav Sharma",
                    "email": "aarav@college.edu",
                    "role": "member",
                    "branch": "CSE",
                    "academicYear": "2026",
                    "semester": "Fall 2026",
                    "mentorId": "mentor-001",
                    "joinedAt": "2026-08-01",
                    "platforms": {"leetcode": "aarav_lc", "codeforces": "aarav_cf"},
                    "status": "active",
                    "emailVerified": True,
                },
            )
            await self.storage.write(
                "users/members/member-002.json",
                {
                    "id": "member-002",
                    "name": "Diya Patel",
                    "email": "diya@college.edu",
                    "role": "member",
                    "branch": "IT",
                    "academicYear": "2026",
                    "semester": "Fall 2026",
                    "mentorId": "mentor-002",
                    "joinedAt": "2026-08-01",
                    "platforms": {"leetcode": "diya_lc"},
                    "status": "active",
                    "emailVerified": True,
                },
            )
            today_potd = {
                "id": "POTD-2026-001",
                "date": today,
                "title": "Two Sum",
                "platform": "LeetCode",
                "difficulty": "Easy",
                "topics": ["Arrays"],
                "url": "https://leetcode.com/problems/two-sum/",
                "deadline": f"{today}T23:59:59",
                "createdBy": "core-001",
                "createdAt": datetime.now(timezone.utc).isoformat(),
                "status": "published",
            }
            await self.storage.write(
                "potds/rotation.json",
                {
                    "anchorDate": today,
                    "mentorOrder": ["mentor-001", "mentor-002"],
                    "overrides": {},
                },
            )
            await self.storage.write(f"potds/{y}/{m}-{d}.json", today_potd)
            await self.storage.write("potds/history.json", [today_potd])
            await self.storage.write("achievements/definitions.json", [])

        asyncio.run(seed())

        cfg = AppConfig(
            port=0,
            node_env="test",
            frontend_url="http://localhost:5173",
            jwt_secret="test-secret",
            storage_driver="local",
            data_dir=self.data_dir,
            auth_store_dir=self.auth_dir,
            database_url="",
            github=GitHubConfig(token="", owner="", repo="", branch="main"),
            enable_cron=False,
            allow_live_cp_fetch=False,
        )
        self.app = create_app(config=cfg, storage=self.storage)
        self._cm = TestClient(self.app)
        self.client = self._cm.__enter__()

    def tearDown(self) -> None:
        self._cm.__exit__(None, None, None)
        shutil.rmtree(self.tmp_root, ignore_errors=True)

    def login_as(self, email: str) -> str:
        res = self.client.post(
            "/api/auth/login", json={"email": email, "password": "CodeHub@123"}
        )
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()["token"]

    def test_rbac_across_roles(self) -> None:
        core_token = self.login_as("core@acm.college.edu")
        mentor_a = self.login_as("mentor.a@acm.college.edu")
        member_token = self.login_as("aarav@college.edu")

        res = self.client.get(
            "/api/users", headers={"Authorization": f"Bearer {member_token}"}
        )
        self.assertEqual(res.status_code, 200)
        ids = {u["id"] for u in res.json()["items"]}
        self.assertTrue("member-001" in ids)
        self.assertFalse("member-002" in ids)

        self.assertEqual(
            self.client.get(
                "/api/analytics/member/member-002",
                headers={"Authorization": f"Bearer {mentor_a}"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.get(
                "/api/analytics/club",
                headers={"Authorization": f"Bearer {mentor_a}"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.get(
                "/api/analytics/club",
                headers={"Authorization": f"Bearer {core_token}"},
            ).status_code,
            200,
        )

    def test_people_cannot_open_other_profiles(self) -> None:
        member = {"Authorization": f"Bearer {self.login_as('aarav@college.edu')}"}
        mentor_a = {"Authorization": f"Bearer {self.login_as('mentor.a@acm.college.edu')}"}
        core = {"Authorization": f"Bearer {self.login_as('core@acm.college.edu')}"}

        # A mentee sees only their own profile, never another mentee's
        for path in ("/api/profiles/member-001", "/api/profiles/member-001/stats"):
            self.assertEqual(self.client.get(path, headers=member).status_code, 200, path)
        for path in (
            "/api/profiles/member-002",
            "/api/profiles/member-002/stats",
            "/api/analytics/member/member-002",
            "/api/users/member-002",
        ):
            self.assertEqual(self.client.get(path, headers=member).status_code, 403, path)

        # A mentor cannot open another mentor or another mentor's mentee
        for path in (
            "/api/users/mentor-002",
            "/api/profiles/member-002",
            "/api/profiles/member-002/stats",
            "/api/analytics/mentor/mentor-002",
            "/api/mentors/mentor-002/members",
        ):
            self.assertIn(self.client.get(path, headers=mentor_a).status_code, (403, 404), path)
        # ...but still sees their own mentee
        self.assertEqual(
            self.client.get("/api/profiles/member-001", headers=mentor_a).status_code, 200
        )

        # The mentor list: Core gets everyone, a mentor only themself,
        # a mentee only their own mentor
        def mentor_ids(headers: dict) -> set:
            r = self.client.get("/api/mentors", headers=headers)
            self.assertEqual(r.status_code, 200, r.text)
            return {m["id"] for m in r.json()["mentors"]}

        self.assertEqual(mentor_ids(core), {"mentor-001", "mentor-002"})
        self.assertEqual(mentor_ids(mentor_a), {"mentor-001"})
        self.assertEqual(mentor_ids(member), {"mentor-001"})

    def test_potd_submit_verify_and_leaderboard(self) -> None:
        core_token = self.login_as("core@acm.college.edu")
        mentor_a = self.login_as("mentor.a@acm.college.edu")
        mentor_b = self.login_as("mentor.b@acm.college.edu")
        member_token = self.login_as("aarav@college.edu")

        # Warm leaderboard cache before submitting & verifying today's POTD
        warm = self.client.get(
            "/api/leaderboard?type=acm-potd",
            headers={"Authorization": f"Bearer {core_token}"},
        )
        self.assertEqual(warm.status_code, 200)
        warm_m1 = next(e for e in warm.json()["entries"] if e["memberId"] == "member-001")
        self.assertEqual(warm_m1["potdsVerified"], 0)
        self.assertEqual(warm_m1["potdStreak"], 0)

        today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        sub_res = self.client.post(
            "/api/potd/submit",
            headers={"Authorization": f"Bearer {member_token}"},
            json={
                "potdId": "POTD-2026-001",
                "date": today,
                "proofUrl": "https://leetcode.com/submissions/detail/123/",
                "notes": "Hash map O(n)",
            },
        )
        self.assertEqual(sub_res.status_code, 201)
        sub_id = sub_res.json()["submission"]["id"]

        self.assertEqual(
            self.client.post(
                "/api/potd/verify",
                headers={"Authorization": f"Bearer {mentor_b}"},
                json={
                    "memberId": "member-001",
                    "submissionId": sub_id,
                    "decision": "Verified",
                },
            ).status_code,
            403,
        )

        ok = self.client.post(
            "/api/potd/verify",
            headers={"Authorization": f"Bearer {mentor_a}"},
            json={
                "memberId": "member-001",
                "submissionId": sub_id,
                "decision": "Verified",
                "comment": "Clean solution",
            },
        )
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.json()["submission"]["status"], "Verified")

        self.assertEqual(
            self.client.get(
                "/api/leaderboard?type=acm-potd",
                headers={"Authorization": f"Bearer {member_token}"},
            ).status_code,
            200,
        )
        lb = self.client.get(
            "/api/leaderboard?type=acm-potd",
            headers={"Authorization": f"Bearer {core_token}"},
        )
        self.assertEqual(lb.status_code, 200)
        self.assertEqual(lb.json()["entries"][0]["memberId"], "member-001")
        self.assertEqual(lb.json()["entries"][0]["potdsVerified"], 1)
        self.assertEqual(lb.json()["entries"][0]["potdStreak"], 1)

    def test_contest_calendar(self) -> None:
        member_token = self.login_as("aarav@college.edu")
        res = self.client.get(
            "/api/analytics/contests/calendar",
            headers={"Authorization": f"Bearer {member_token}"},
        )
        self.assertEqual(res.status_code, 200)
        platforms = {e["platform"] for e in res.json()["events"]}
        self.assertTrue({"LeetCode", "Codeforces", "CodeChef", "AtCoder"} <= platforms)

    def test_handle_change_approvals_and_snapshot_cleanup(self) -> None:
        today = datetime.now(timezone.utc).strftime("%Y-%m-%d")

        async def seed_history() -> None:
            await self.storage.write(
                "profiles/member-001.json",
                {
                    "memberId": "member-001",
                    "handles": {"leetcode": "aarav_lc", "codeforces": "aarav_cf"},
                    "leetcode": {
                        "username": "aarav_lc",
                        "totalSolved": 300,
                        "easySolved": 100,
                        "mediumSolved": 150,
                        "hardSolved": 50,
                        "contestRating": 1850,
                        "contestsAttended": 10,
                        "currentStreak": 5,
                        "activeDays": 90,
                        "submissionCalendar": {},
                        "recentSubmissions": [],
                        "lastSyncedAt": "2026-09-01T10:00:00.000Z",
                        "syncStatus": "ok",
                    },
                    "codeforces": {
                        "handle": "aarav_cf",
                        "rating": 1510,
                        "maxRating": 1550,
                        "rank": "specialist",
                        "maxRank": "specialist",
                        "solvedCount": 200,
                        "lastSyncedAt": "2026-09-01T10:00:00.000Z",
                        "syncStatus": "ok",
                    },
                    "codechef": None,
                    "updatedAt": "2026-09-01T10:00:00.000Z",
                },
            )
            await self.storage.write(
                "contests/contest-history.json",
                [
                    {
                        "id": "lc-m1",
                        "memberId": "member-001",
                        "platform": "LeetCode",
                        "contestId": "wc-400",
                        "contestName": "Weekly Contest 400",
                        "date": "2026-08-15",
                        "rank": 1200,
                        "ratingBefore": 1800,
                        "ratingAfter": 1850,
                        "ratingDelta": 50,
                        "problemsSolved": 3,
                    },
                    {
                        "id": "cf-m1",
                        "memberId": "member-001",
                        "platform": "Codeforces",
                        "contestId": "cf-950",
                        "contestName": "Codeforces Round 950",
                        "date": "2026-08-20",
                        "rank": 900,
                        "ratingBefore": 1490,
                        "ratingAfter": 1510,
                        "ratingDelta": 20,
                        "problemsSolved": 4,
                    },
                ],
            )
            await self.storage.write(
                "statistics/snapshots/2026-09-01.json",
                [
                    {
                        "date": "2026-09-01",
                        "memberId": "member-001",
                        "totalSolvedAllPlatforms": 500,
                        "leetcodeRating": 1850,
                        "codeforcesRating": 1510,
                        "codechefRating": None,
                        "acmPotdsVerified": 0,
                        "acmScore": 100,
                    }
                ],
            )
            await self.storage.write(
                f"statistics/snapshots/{today}.json",
                [
                    {
                        "date": today,
                        "memberId": "member-001",
                        "totalSolvedAllPlatforms": 500,
                        "leetcodeRating": 1850,
                        "codeforcesRating": 1510,
                        "codechefRating": None,
                        "acmPotdsVerified": 0,
                        "acmScore": 100,
                    }
                ],
            )

        asyncio.run(seed_history())

        core_token = self.login_as("core@acm.college.edu")
        mentor_a = self.login_as("mentor.a@acm.college.edu")
        mentor_b = self.login_as("mentor.b@acm.college.edu")
        member_token = self.login_as("aarav@college.edu")

        req_res = self.client.post(
            "/api/profiles/connect",
            headers={"Authorization": f"Bearer {member_token}"},
            json={"leetcode": "aarav_new_lc", "codeforces": "aarav_cf"},
        )
        self.assertEqual(req_res.status_code, 202)
        req_id = req_res.json()["request"]["id"]

        for bad_tok in (member_token, mentor_b):
            self.assertEqual(
                self.client.post(
                    f"/api/profiles/change-requests/{req_id}/review",
                    headers={"Authorization": f"Bearer {bad_tok}"},
                    json={"decision": "approved"},
                ).status_code,
                403,
            )

        # Main admin (core@acm.college.edu) also sees member requests in pendingApprovals
        main_pending = self.client.get(
            "/api/profiles/change-requests",
            headers={"Authorization": f"Bearer {core_token}"},
        )
        self.assertEqual(main_pending.status_code, 200)
        self.assertTrue(
            any(r["id"] == req_id for r in main_pending.json()["pendingApprovals"])
        )

        app_res = self.client.post(
            f"/api/profiles/change-requests/{req_id}/review",
            headers={"Authorization": f"Bearer {mentor_a}"},
            json={"decision": "approved"},
        )
        self.assertEqual(app_res.status_code, 200)
        self.assertEqual(
            app_res.json()["syncResult"]["profile"]["handles"]["leetcode"],
            "aarav_new_lc",
        )

        analytics = self.client.get(
            "/api/analytics/member/member-001",
            headers={"Authorization": f"Bearer {member_token}"},
        )
        self.assertEqual(analytics.status_code, 200)
        body = analytics.json()
        self.assertEqual(len(body["contests"]), 1)
        self.assertEqual(body["contests"][0]["platform"], "Codeforces")
        snap_map = {s["date"]: s for s in body["snapshots"]}
        self.assertIsNone(snap_map["2026-09-01"]["leetcodeRating"])
        self.assertEqual(snap_map["2026-09-01"]["codeforcesRating"], 1510)
        self.assertIsNone(snap_map[today]["leetcodeRating"])
        self.assertEqual(snap_map[today]["codeforcesRating"], 1510)

        # Mentor change request -> Core approval
        m_req = self.client.post(
            "/api/profiles/connect",
            headers={"Authorization": f"Bearer {mentor_a}"},
            json={"codeforces": "vikram_cf"},
        )
        self.assertEqual(m_req.status_code, 202)
        m_req_id = m_req.json()["request"]["id"]
        self.assertEqual(
            self.client.post(
                f"/api/profiles/change-requests/{m_req_id}/review",
                headers={"Authorization": f"Bearer {mentor_a}"},
                json={"decision": "approved"},
            ).status_code,
            403,
        )
        core_app = self.client.post(
            f"/api/profiles/change-requests/{m_req_id}/review",
            headers={"Authorization": f"Bearer {core_token}"},
            json={"decision": "approved"},
        )
        self.assertEqual(core_app.status_code, 200)
        self.assertEqual(
            core_app.json()["syncResult"]["profile"]["handles"]["codeforces"],
            "vikram_cf",
        )

    def test_new_link_request_keeps_earlier_pending_links(self) -> None:
        member = {"Authorization": f"Bearer {self.login_as('aarav@college.edu')}"}
        mentor = {"Authorization": f"Bearer {self.login_as('mentor.a@acm.college.edu')}"}

        def connect(body):
            return self.client.post("/api/profiles/connect", headers=member, json=body)

        def pending():
            res = self.client.get("/api/profiles/change-requests", headers=mentor)
            return res.json()["pendingApprovals"]

        saved_lc = connect({"github": "aarav-gh", "reason": "first"}).json()["platforms"]["leetcode"]
        self.assertEqual(connect({"kaggle": "aarav-kg", "reason": "second"}).status_code, 202)
        self.assertEqual(connect({"leetcode": "aarav_new_lc"}).status_code, 202)

        # All three links wait together in one request.
        reqs = pending()
        self.assertEqual(len(reqs), 1)
        wanted = reqs[0]["requestedPlatforms"]
        self.assertEqual(wanted["github"], "aarav-gh")
        self.assertEqual(wanted["kaggle"], "aarav-kg")
        self.assertEqual(wanted["leetcode"], "aarav_new_lc")
        self.assertEqual(reqs[0]["reason"], "first; second")

        # Asking for the saved handle again drops only that link.
        self.assertEqual(connect({"leetcode": saved_lc}).status_code, 202)
        wanted = pending()[0]["requestedPlatforms"]
        self.assertEqual(wanted["leetcode"], saved_lc)
        self.assertEqual(wanted["github"], "aarav-gh")

        res = self.client.post(
            f"/api/profiles/change-requests/{pending()[0]['id']}/review",
            headers=mentor,
            json={"decision": "approved"},
        )
        self.assertEqual(res.status_code, 200, res.text)
        saved = connect({}).json()["platforms"]
        self.assertEqual((saved["github"], saved["kaggle"]), ("aarav-gh", "aarav-kg"))

        # Undoing the only pending change withdraws the request.
        self.assertEqual(connect({"github": "other-gh"}).status_code, 202)
        self.assertFalse(connect({"github": "aarav-gh"}).json()["pendingApproval"])
        self.assertEqual(pending(), [])

    def test_sync_stores_github_dev_stats(self) -> None:
        async def add_github() -> None:
            found = await self.storage.read("users/members/member-001.json")
            member = found.data
            member["platforms"]["github"] = "aarav-gh"
            await self.storage.write(
                "users/members/member-001.json", member, expected_sha=found.sha
            )

        asyncio.run(add_github())
        member = {"Authorization": f"Bearer {self.login_as('aarav@college.edu')}"}
        res = self.client.post("/api/profiles/member-001/sync", headers=member)
        self.assertEqual(res.status_code, 200, res.text)
        # Live fetching is off in tests, so GitHub is stored as not refreshed.
        gh = self.client.get("/api/profiles/member-001", headers=member).json()["cpProfile"]["github"]
        self.assertEqual(gh["username"], "aarav-gh")
        self.assertEqual(gh["syncStatus"], "error")

    def test_mentor_analytics_follow_linked_profiles(self) -> None:
        async def seed() -> None:
            # LeetCode stats match the linked handle; Codeforces ones are from an old handle.
            await self.storage.write(
                "profiles/member-001.json",
                {
                    "memberId": "member-001",
                    "handles": {"leetcode": "aarav_lc", "codeforces": "old_cf"},
                    "leetcode": {"username": "Aarav_LC", "totalSolved": 40, "contestRating": 1500},
                    "codeforces": {"handle": "old_cf", "solvedCount": 99, "rating": 1900},
                    "codechef": None,
                    "updatedAt": "2026-09-01T00:00:00Z",
                },
            )

        asyncio.run(seed())
        mentor = {"Authorization": f"Bearer {self.login_as('mentor.a@acm.college.edu')}"}

        def summary():
            res = self.client.get("/api/analytics/mentor/mentor-001", headers=mentor)
            self.assertEqual(res.status_code, 200, res.text)
            self.assertEqual(res.json()["overview"]["linkedCount"], 1)
            rows = res.json()["memberSummaries"]
            self.assertEqual([r["memberId"] for r in rows], ["member-001"])
            return rows[0]

        row = summary()
        self.assertEqual(row["platforms"], {"leetcode": "aarav_lc", "codeforces": "aarav_cf"})
        self.assertEqual(row["totalSolved"], 40)
        self.assertEqual(row["leetcodeRating"], 1500)
        self.assertIsNone(row["codeforcesRating"])
        self.assertEqual(row["needsSync"], ["codeforces"])
        self.assertEqual(row["syncFailed"], [])

        # A mentor can sync their mentee. Live fetching is off here, so the sync
        # fails, which must be reported as failed instead of still waiting.
        sync = self.client.post("/api/profiles/member-001/sync", headers=mentor)
        self.assertEqual(sync.status_code, 200, sync.text)
        row = summary()
        self.assertEqual(row["needsSync"], [])
        self.assertIn("codeforces", row["syncFailed"])

        report = self.client.get("/api/analytics/mentor/mentor-001/report", headers=mentor)
        self.assertEqual(report.json()["rows"][0]["codeforcesRating"], "")

    def test_mentor_can_open_own_dashboard_without_member_record(self) -> None:
        mentor = {"Authorization": f"Bearer {self.login_as('mentor.a@acm.college.edu')}"}
        for path in ("/api/profiles/mentor-001", "/api/analytics/member/mentor-001"):
            res = self.client.get(path, headers=mentor)
            self.assertEqual(res.status_code, 200, res.text)
            self.assertEqual(res.json()["member"]["name"], "Vikram Nair")
            self.assertEqual(res.json()["member"]["platforms"], {})
            self.assertIsNone(res.json()["cpProfile"])
            # The fallback is only for a user's own account.
            other = self.client.get(path.replace("001", "002"), headers=mentor)
            self.assertEqual(other.status_code, 404)

    def test_leaderboard_years_by_role(self) -> None:
        async def seed_years() -> None:
            await self.storage.write(
                "users/members/fy-001.json",
                {
                    "id": "fy-001",
                    "name": "First Year One",
                    "email": "fy1@college.edu",
                    "role": "member",
                    "branch": "CSE",
                    "academicYear": "1st Year",
                    "semester": "Fall 2026",
                    "mentorId": "mentor-001",
                    "joinedAt": "2026-08-01",
                    "platforms": {},
                    "status": "active",
                    "emailVerified": True,
                },
            )
            await self.storage.write(
                "users/members/sy-001.json",
                {
                    "id": "sy-001",
                    "name": "Second Year One",
                    "email": "sy1@college.edu",
                    "role": "member",
                    "branch": "IT",
                    "academicYear": "2nd Year",
                    "semester": "Fall 2026",
                    "mentorId": "mentor-002",
                    "joinedAt": "2025-08-01",
                    "platforms": {},
                    "status": "active",
                    "emailVerified": True,
                },
            )
            await self.storage.write(
                "users/members/ty-001.json",
                {
                    "id": "ty-001",
                    "name": "Third Year One",
                    "email": "ty1@college.edu",
                    "role": "member",
                    "branch": "ENTC",
                    "academicYear": "3rd Year",
                    "semester": "Fall 2026",
                    "mentorId": "mentor-002",
                    "joinedAt": "2024-08-01",
                    "platforms": {},
                    "status": "active",
                    "emailVerified": True,
                },
            )
            # A mentee of another mentor whose year cannot be worked out
            # counts as a 1st year.
            await self.storage.write(
                "users/members/unk-001.json",
                {
                    "id": "unk-001",
                    "name": "Unknown Year",
                    "email": "unk1@college.edu",
                    "role": "member",
                    "branch": "CSE",
                    "academicYear": "CSE-A",
                    "semester": "Fall",
                    "mentorId": "mentor-002",
                    "joinedAt": "2026-08-01",
                    "platforms": {},
                    "status": "active",
                    "emailVerified": True,
                },
            )
            # Years saved as the joining year, as real data often is.
            for mid, joined in (("new-001", this_intake), ("old-001", this_intake - 1)):
                await self.storage.write(
                    f"users/members/{mid}.json",
                    {
                        "id": mid,
                        "name": f"Batch {joined}",
                        "email": f"{mid}@college.edu",
                        "role": "member",
                        "branch": "CSE",
                        "academicYear": str(joined),
                        "semester": "Fall",
                        "mentorId": None,
                        "joinedAt": f"{joined}-08-01",
                        "platforms": {},
                        "status": "active",
                        "emailVerified": True,
                    },
                )

        now = datetime.now(timezone.utc)
        this_intake = now.year if now.month >= 7 else now.year - 1
        asyncio.run(seed_years())
        # The shared fixture saves member-001/002 with year "2026".
        fixture_first = {"member-001", "member-002"} if year_of_study("2026") == "1st" else set()
        first_years = {"fy-001", "new-001", "unk-001"} | fixture_first
        mentor_headers = {"Authorization": f"Bearer {self.login_as('mentor.a@acm.college.edu')}"}
        core_headers = {"Authorization": f"Bearer {self.login_as('core@acm.college.edu')}"}
        member_headers = {"Authorization": f"Bearer {self.login_as('aarav@college.edu')}"}

        second_years = {"sy-001", "old-001"}

        def ids_for(headers: dict, query: str = "") -> set:
            r = self.client.get(f"/api/leaderboard?type=acm-overall{query}", headers=headers)
            self.assertEqual(r.status_code, 200, f"{query}: {r.text}")
            return {e["memberId"] for e in r.json()["entries"]}

        # Mentors: 1st + 2nd years together (plus their own mentees), or each year alone
        for query in ("", "&year=all"):
            self.assertEqual(
                ids_for(mentor_headers, query), first_years | second_years | {"member-001"}
            )
        self.assertEqual(ids_for(mentor_headers, "&year=1st"), first_years)
        self.assertEqual(ids_for(mentor_headers, "&year=second"), second_years)

        # Mentor B's own 3rd-year mentee shows only in the combined view; ranks are 1..n
        mentor_b = {"Authorization": f"Bearer {self.login_as('mentor.b@acm.college.edu')}"}
        res_b = self.client.get("/api/leaderboard?type=acm-overall", headers=mentor_b)
        self.assertEqual(res_b.status_code, 200, res_b.text)
        entries_b = res_b.json()["entries"]
        expected_b = first_years | second_years | {"member-002", "ty-001"}
        self.assertEqual({e["memberId"] for e in entries_b}, expected_b)
        self.assertEqual([e["rank"] for e in entries_b], list(range(1, len(expected_b) + 1)))
        self.assertEqual(ids_for(mentor_b, "&year=2nd"), second_years)

        # Mentees: 1st years only, on every leaderboard tab
        self.assertEqual(ids_for(member_headers), first_years)
        self.assertEqual(ids_for(member_headers, "&year=1st"), first_years)
        res_m = self.client.get("/api/leaderboard?type=leetcode", headers=member_headers)
        self.assertEqual(res_m.status_code, 200, res_m.text)
        self.assertEqual({e["memberId"] for e in res_m.json()["entries"]}, first_years)

        # A 2nd-year mentee sees all 2nd years, and only them
        sy_token = self.app.state.container.auth_store.sign_token(
            {"sub": "sy-001", "email": "sy1@college.edu", "role": "member"}
        )
        sy_headers = {"Authorization": f"Bearer {sy_token}"}
        res_sy = self.client.get("/api/leaderboard?type=acm-overall", headers=sy_headers)
        self.assertEqual(res_sy.status_code, 200, res_sy.text)
        self.assertEqual({e["memberId"] for e in res_sy.json()["entries"]}, second_years)
        self.assertEqual(res_sy.json()["year"], "2nd")
        self.assertEqual(ids_for(sy_headers, "&year=2nd"), second_years)

        # Years outside a role's range are refused
        for headers, query in (
            (mentor_headers, "&year=3rd"),
            (mentor_b, "&year=third"),
            (member_headers, "&year=2nd"),
            (member_headers, "&year=3rd"),
            (sy_headers, "&year=1st"),
        ):
            r = self.client.get(f"/api/leaderboard?type=acm-overall{query}", headers=headers)
            self.assertEqual(r.status_code, 403, f"Expected 403 for {query}")

        # Core keeps full access across years
        core_all = self.client.get("/api/leaderboard?type=acm-overall", headers=core_headers)
        self.assertEqual(core_all.status_code, 200)
        core_ids = {e["memberId"] for e in core_all.json()["entries"]}
        self.assertTrue({"fy-001", "sy-001", "ty-001", "new-001", "old-001"} <= core_ids)

        # Core can view each year on its own; joining years count too
        def core_year(y: str) -> set:
            r = self.client.get(f"/api/leaderboard?type=acm-overall&year={y}", headers=core_headers)
            self.assertEqual(r.status_code, 200, r.text)
            return {e["memberId"] for e in r.json()["entries"]}

        self.assertEqual(core_year("1st"), first_years)
        self.assertEqual(core_year("2nd"), {"sy-001", "old-001"})
        self.assertEqual(core_year("3rd"), {"ty-001"})
        by_id = {e["memberId"]: e for e in core_all.json()["entries"]}
        self.assertEqual(by_id["new-001"]["yearOfStudy"], "1st")
        self.assertEqual(by_id["old-001"]["yearOfStudy"], "2nd")

    def test_new_users_appear_on_leaderboard(self) -> None:
        core = {"Authorization": f"Bearer {self.login_as('core@acm.college.edu')}"}
        mentor = {"Authorization": f"Bearer {self.login_as('mentor.a@acm.college.edu')}"}

        def entries(headers: dict, query: str = "") -> dict:
            r = self.client.get(f"/api/leaderboard?type=acm-overall{query}", headers=headers)
            self.assertEqual(r.status_code, 200, r.text)
            return {e["memberId"]: e for e in r.json()["entries"]}

        entries(core)  # load once, so a stale result would show up below

        def create(body: dict) -> str:
            r = self.client.post(
                "/api/users",
                json={"branch": "CSE", "academicYear": "2026", "password": "Secret@123", **body},
                headers=core,
            )
            self.assertEqual(r.status_code, 201, r.text)
            return r.json()["user"]["id"]

        mentee_id = create({"name": "New Mentee", "email": "new.mentee@college.edu"})
        mentor_id = create(
            {"name": "New Mentor", "email": "new.mentor@college.edu", "role": "mentor", "year": "2nd"}
        )
        core_id = create({"name": "New Core", "email": "new.core@college.edu", "role": "core"})

        everyone = entries(core)
        self.assertIn(mentee_id, everyone)
        self.assertIn(mentor_id, everyone)
        self.assertIn(core_id, everyone)
        self.assertEqual(everyone[mentor_id]["role"], "mentor")
        self.assertEqual(everyone[mentor_id]["yearOfStudy"], "2nd")
        # Core's academicYear is the session, not a joining year: no year, "All" only
        self.assertIsNone(everyone[core_id]["yearOfStudy"])
        # Mentors are never placed among the 1st years by their session year
        self.assertIsNone(everyone["mentor-002"]["yearOfStudy"])

        self.assertIn(mentee_id, entries(core, "&year=1st"))
        self.assertIn(mentor_id, entries(core, "&year=2nd"))
        self.assertNotIn(core_id, entries(core, "&year=1st"))
        self.assertNotIn("mentor-002", entries(core, "&year=1st"))
        mentor_view = entries(mentor)
        self.assertIn(mentee_id, mentor_view)
        self.assertIn(mentor_id, mentor_view)
        self.assertNotIn(core_id, mentor_view)
        # Each person is listed once
        r = self.client.get("/api/leaderboard?type=acm-overall", headers=core)
        ids = [e["memberId"] for e in r.json()["entries"]]
        self.assertEqual(len(ids), len(set(ids)))

    def test_cancelled_potds_visible_only_to_main_admin(self) -> None:
        main_admin = {"Authorization": f"Bearer {self.login_as('core@acm.college.edu')}"}
        mentor = {"Authorization": f"Bearer {self.login_as('mentor.a@acm.college.edu')}"}
        member = {"Authorization": f"Bearer {self.login_as('aarav@college.edu')}"}

        other_core_res = self.client.post(
            "/api/users",
            json={
                "name": "Other Core",
                "email": "other.core@college.edu",
                "role": "core",
                "branch": "CSE",
                "academicYear": "2026",
                "password": "CodeHub@123",
            },
            headers=main_admin,
        )
        self.assertEqual(other_core_res.status_code, 201, other_core_res.text)
        other_core = {"Authorization": f"Bearer {self.login_as('other.core@college.edu')}"}

        from datetime import timedelta

        today = (datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)).strftime("%Y-%m-%d")
        created = self.client.post(
            "/api/potd",
            headers=main_admin,
            json={
                "date": today,
                "title": "Cancelled Test POTD",
                "platform": "LeetCode",
                "difficulty": "Medium",
                "topics": ["Graphs"],
                "url": "https://leetcode.com/problems/number-of-islands/",
                "status": "published",
            },
        )
        self.assertEqual(created.status_code, 201, created.text)
        potd_id = created.json()["potd"]["id"]

        cancelled = self.client.patch(
            f"/api/potd/{potd_id}",
            headers=main_admin,
            json={"status": "cancelled"},
        )
        self.assertEqual(cancelled.status_code, 200, cancelled.text)

        # Main admin sees cancelled POTD in both history and rotation
        main_hist = self.client.get("/api/potd/history", headers=main_admin).json()["potds"]
        self.assertTrue(any(p["id"] == potd_id for p in main_hist))
        main_rot = self.client.get("/api/potd/rotation?days=3", headers=main_admin).json()["schedule"]
        self.assertEqual((main_rot[0].get("potd") or {}).get("id"), potd_id)

        # Other core, mentor, and member do NOT see cancelled POTD
        for hdrs in (other_core, mentor, member):
            hist = self.client.get("/api/potd/history", headers=hdrs).json()["potds"]
            self.assertFalse(any(p["id"] == potd_id for p in hist))
            rot = self.client.get("/api/potd/rotation?days=3", headers=hdrs).json()["schedule"]
            self.assertIsNone(rot[0].get("potd"))
