from __future__ import annotations

import os
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from app.config import DEFAULT_DEV_JWT_SECRET, AppConfig, GitHubConfig, load_config
from app.csv_utils import sanitize_csv_cell
from app.integrations.codechef import parse_codechef_contests
from app.integrations.codeforces import CodeforcesClient
from app.integrations.github import GitHubClient
from app.integrations.solved_history import merge_solved_history
from app.main import create_app
from app.scoring import _clamp_100, _normalize_weights
from app.storage import LocalFileStorageService


class TestSecurityAndReliabilityFixes(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        import asyncio

        self._tmp = tempfile.TemporaryDirectory()
        self.data_dir = os.path.join(self._tmp.name, "data")
        self.auth_dir = os.path.join(self._tmp.name, "auth")
        self.storage = LocalFileStorageService(self.data_dir, cache_ttl_ms=0)

        async def _seed() -> None:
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
                        "specialization": ["Graphs"],
                        "maxCapacity": 15,
                        "joinedAt": "2025-08-01",
                        "status": "active",
                    }
                ],
            )

        asyncio.run(_seed())
        cfg = AppConfig(
            port=4000,
            node_env="test",
            frontend_url="http://localhost:5173",
            jwt_secret="unit-test-secret-key-not-default-12345",
            storage_driver="local",
            data_dir=self.data_dir,
            auth_store_dir=self.auth_dir,
            github=GitHubConfig(token="", owner="", repo="", branch="main"),
            enable_cron=False,
            allow_live_cp_fetch=False,
        )
        self.app = create_app(config=cfg, storage=self.storage)
        self.client_ctx = TestClient(self.app)
        self.client = self.client_ctx.__enter__()

    def tearDown(self) -> None:
        self.client_ctx.__exit__(None, None, None)
        self._tmp.cleanup()

    def _login(self, email: str, password: str = "CodeHub@123") -> dict:
        res = self.client.post(
            "/api/auth/login", json={"email": email, "password": password}
        )
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()

    def _headers(self, token: str) -> dict:
        return {"Authorization": f"Bearer {token}"}

    def test_config_rejects_default_or_missing_jwt_secret_in_prod(self) -> None:
        with patch.dict(
            os.environ,
            {"NODE_ENV": "production", "JWT_SECRET": "", "VERCEL": "1"},
            clear=False,
        ):
            with self.assertRaises(RuntimeError):
                load_config()
        with patch.dict(
            os.environ,
            {
                "NODE_ENV": "production",
                "JWT_SECRET": DEFAULT_DEV_JWT_SECRET,
                "VERCEL": "",
            },
            clear=False,
        ):
            with self.assertRaises(RuntimeError):
                load_config()

    def test_mass_assignment_and_main_admin_guards(self) -> None:
        main_headers = self._headers(self._login("core@acm.college.edu")["token"])
        self.assertEqual(
            self.client.post(
                "/api/users/mentor-001/promote-core", headers=main_headers
            ).status_code,
            200,
        )
        sec_headers = self._headers(self._login("mentor.a@acm.college.edu")["token"])

        # Extra unknown fields rejected
        bad_extra = self.client.patch(
            "/api/auth/profile",
            headers=sec_headers,
            json={"role": "core", "tokenValidAfter": 0},
        )
        self.assertEqual(bad_extra.status_code, 400, bad_extra.text)

        # Secondary core cannot claim main admin email (rejected as forbidden extra field) or reset main admin password
        claim = self.client.patch(
            "/api/users/mentor-001",
            headers=sec_headers,
            json={"email": "core@acm.college.edu"},
        )
        self.assertEqual(claim.status_code, 400, claim.text)

        reset = self.client.post(
            "/api/users/core-001/reset-password", headers=sec_headers, json={}
        )
        self.assertEqual(reset.status_code, 403, reset.text)

        deactivate = self.client.post(
            "/api/users/core-001/deactivate", headers=sec_headers
        )
        self.assertEqual(deactivate.status_code, 403, deactivate.text)

    def test_mentor_broadcast_idor_and_csv_neutralization(self) -> None:
        mentor_headers = self._headers(self._login("mentor.a@acm.college.edu")["token"])
        main_headers = self._headers(self._login("core@acm.college.edu")["token"])

        # Mentor cannot broadcast to "all"
        b = self.client.post(
            "/api/notifications/announce",
            headers=mentor_headers,
            json={"title": "Spam", "message": "Hello everyone", "recipientId": "all"},
        )
        self.assertEqual(b.status_code, 403, b.text)

        # Create two members for IDOR checks
        m1 = self.client.post(
            "/api/users",
            headers=main_headers,
            json={
                "name": "=CMD|'/C calc'!A0",
                "email": "m1.sec@college.edu",
                "branch": "CSE",
                "academicYear": "2028",
                "year": "1st",
                "password": "UserPass123",
            },
        )
        m2 = self.client.post(
            "/api/users",
            headers=main_headers,
            json={
                "name": "Member Two",
                "email": "m2.sec@college.edu",
                "branch": "CSE",
                "academicYear": "2028",
                "year": "1st",
                "password": "UserPass123",
            },
        )
        self.assertEqual(m1.status_code, 201, m1.text)
        self.assertEqual(m2.status_code, 201, m2.text)
        m1_id = m1.json()["user"]["id"]
        m2_id = m2.json()["user"]["id"]
        m1_headers = self._headers(
            self._login("m1.sec@college.edu", "UserPass123")["token"]
        )

        # IDOR: member 1 cannot inspect member 2 achievements
        ach = self.client.get(
            f"/api/achievements?memberId={m2_id}", headers=m1_headers
        )
        self.assertEqual(ach.status_code, 403, ach.text)

        # Main admin posts a targeted notification to m2; m1 cannot mark it read
        posted = self.client.post(
            "/api/notifications/announce",
            headers=main_headers,
            json={"title": "Secret", "message": "For m2", "recipientId": m2_id},
        )
        self.assertEqual(posted.status_code, 201, posted.text)
        nid = posted.json()["notification"]["id"]
        mark = self.client.patch(f"/api/notifications/{nid}/read", headers=m1_headers)
        self.assertEqual(mark.status_code, 404, mark.text)

        # readBy is stripped from list_notifications
        m2_headers = self._headers(
            self._login("m2.sec@college.edu", "UserPass123")["token"]
        )
        notif_list = self.client.get("/api/notifications", headers=m2_headers)
        self.assertEqual(notif_list.status_code, 200)
        for n in notif_list.json()["notifications"]:
            self.assertNotIn("readBy", n)

        # CSV injection neutralized
        self.assertEqual(sanitize_csv_cell("=CMD|x"), "'=CMD|x")
        export = self.client.get("/api/admin/export?format=csv", headers=main_headers)
        self.assertEqual(export.status_code, 200)
        self.assertIn("'=CMD|", export.text)

        # Batch id overwrite prevented
        batch = self.client.post(
            "/api/admin/batches",
            headers=main_headers,
            json={
                "name": "Spring Test",
                "academicYear": "2027",
                "semester": "Spring",
                "startDate": "2027-01-01",
                "endDate": "2027-05-01",
                "active": True,
                "id": "custom-pwned-id",
            },
        )
        self.assertEqual(batch.status_code, 400, batch.text)

        # Unsafe URLs rejected
        bad_avatar = self.client.patch(
            "/api/auth/profile",
            headers=m1_headers,
            json={"avatarUrl": "javascript:alert(1)"},
        )
        self.assertEqual(bad_avatar.status_code, 400, bad_avatar.text)

        # Verify year preserved across promote/demote
        self.assertEqual(
            self.client.post(
                f"/api/users/{m1_id}/promote", headers=main_headers
            ).status_code,
            200,
        )
        dem = self.client.post(f"/api/users/{m1_id}/demote", headers=main_headers)
        self.assertEqual(dem.status_code, 200, dem.text)
        self.assertEqual(dem.json()["member"]["year"], "1st")

    def test_potd_future_hide_unsafe_url_and_nan_weights(self) -> None:
        main_headers = self._headers(self._login("core@acm.college.edu")["token"])
        m_res = self.client.post(
            "/api/users",
            headers=main_headers,
            json={
                "name": "POTD Member",
                "email": "potdm@college.edu",
                "branch": "CSE",
                "academicYear": "2028",
                "password": "UserPass123",
            },
        )
        m_headers = self._headers(
            self._login("potdm@college.edu", "UserPass123")["token"]
        )

        # Create a future POTD
        future_date = (
            datetime.now(timezone.utc) + timedelta(hours=5, minutes=30, days=2)
        ).strftime("%Y-%m-%d")
        fut = self.client.post(
            "/api/potd",
            headers=main_headers,
            json={
                "date": future_date,
                "title": "Secret Future Problem",
                "platform": "LeetCode",
                "difficulty": "Hard",
                "url": "https://leetcode.com/problems/two-sum/",
                "topics": ["Arrays"],
                "status": "published",
            },
        )
        self.assertEqual(fut.status_code, 201, fut.text)
        fut_id = fut.json()["potd"]["id"]
        self.assertEqual(fut.json()["potd"]["status"], "scheduled")

        # Hidden from member in rotation
        rot = self.client.get("/api/potd/rotation?days=5", headers=m_headers)
        self.assertEqual(rot.status_code, 200)
        for day in rot.json()["schedule"]:
            if day["date"] == future_date:
                self.assertIsNone(day["potd"])

        # Pre-submit rejected & unsafe proofUrl rejected
        presub = self.client.post(
            "/api/potd/submit",
            headers=m_headers,
            json={
                "potdId": fut_id,
                "date": future_date,
                "proofUrl": "https://leetcode.com/submissions/detail/1/",
            },
        )
        self.assertEqual(presub.status_code, 400, presub.text)

        bad_proof = self.client.post(
            "/api/potd/submit",
            headers=m_headers,
            json={
                "potdId": fut_id,
                "date": future_date,
                "proofUrl": "javascript:alert(1)",
            },
        )
        self.assertEqual(bad_proof.status_code, 400, bad_proof.text)

        # NaN/Inf scoring helpers safely clamp non-finite inputs to 0.0
        self.assertEqual(_clamp_100(float("nan")), 0.0)
        self.assertEqual(_clamp_100(float("inf")), 0.0)
        w = _normalize_weights({"problemSolving": float("nan"), "contest": -1.0})
        self.assertAlmostEqual(sum(w.values()), 1.0, places=3)

        # Reject invalid scoring weights over HTTP
        bad_settings = self.client.patch(
            "/api/admin/settings",
            headers=main_headers,
            json={"scoringWeights": {"problemSolving": 5.0}},
        )
        self.assertEqual(bad_settings.status_code, 400, bad_settings.text)

        # auto-detect without cpProfile returns consistent keys
        ad = self.client.post("/api/potd/auto-detect", headers=m_headers, json={})
        self.assertEqual(ad.status_code, 200, ad.text)
        for key in ("detected", "alreadyVerified", "alreadyPending", "submissions", "syncWarnings"):
            self.assertIn(key, ad.json())

    async def test_integrations_hardening(self) -> None:
        # GitHub rejects invalid handles and ignores GITHUB_TOKEN
        with patch.dict(os.environ, {"GITHUB_TOKEN": "write-secret", "GITHUB_STATS_TOKEN": ""}, clear=False):
            gh = GitHubClient()
            self.assertEqual(gh.token, "")
            with self.assertRaises(RuntimeError):
                await gh.fetch_profile("../evil", "m1", None, True)

        # CodeChef rejects NaN JSON constants
        html = "var all_rating = [{'rating': NaN}];"
        self.assertEqual(parse_codechef_contests(html, "m1"), [])

        # solved_history ignores invalid timestamps and bad date keys
        merged = merge_solved_history(
            {"not-a-date": [{"id": "x"}], "2026-12-10": [{"id": "", "timestamp": 1700000000}]},
            [{"id": "p1", "timestamp": "NaN"}, {"id": "p2", "timestamp": "1796860800"}],
        )
        self.assertNotIn("not-a-date", merged)
        self.assertEqual(len(merged), 1)

        # Codeforces raises on user.status failure instead of wiping to 0
        async def _handler(request: httpx.Request) -> httpx.Response:
            if "user.info" in str(request.url):
                return httpx.Response(200, json={"status": "OK", "result": [{"handle": "alice", "rating": 1400}]})
            if "user.rating" in str(request.url):
                return httpx.Response(200, json={"status": "OK", "result": []})
            return httpx.Response(503, json={"status": "FAILED", "comment": "overload"})

        transport = httpx.MockTransport(_handler)
        orig_client = httpx.AsyncClient

        def _patched_client(*args, **kwargs):
            kwargs["transport"] = transport
            return orig_client(*args, **kwargs)

        with patch("app.integrations.codeforces.httpx.AsyncClient", side_effect=_patched_client):
            with patch("app.integrations.codeforces.asyncio.sleep", return_value=None):
                with self.assertRaises(RuntimeError):
                    await CodeforcesClient().fetch_profile("alice", "m1", None, True)
