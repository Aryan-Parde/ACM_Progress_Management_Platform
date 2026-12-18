from __future__ import annotations

import asyncio
import os
import shutil
import tempfile
import unittest

from fastapi.testclient import TestClient

from app.config import AppConfig, GitHubConfig
from app.main import create_app
from app.storage import LocalFileStorageService


class TestAuthAndUserManagement(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_root = tempfile.mkdtemp(prefix="acm-auth-users-")
        self.data_dir = os.path.join(self.tmp_root, "data")
        self.auth_dir = os.path.join(self.tmp_root, "auth")
        self.storage = LocalFileStorageService(self.data_dir, cache_ttl_ms=1000)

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
                        "specialization": ["Graphs"],
                        "maxCapacity": 15,
                        "joinedAt": "2025-08-01",
                        "status": "active",
                    }
                ],
            )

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

    def login_as(self, email: str, password: str = "CodeHub@123") -> dict:
        res = self.client.post(
            "/api/auth/login", json={"email": email, "password": password}
        )
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()

    def test_email_validation_and_normalization(self) -> None:
        core_token = self.login_as("core@acm.college.edu")["token"]
        bad = self.client.post(
            "/api/users",
            headers={"Authorization": f"Bearer {core_token}"},
            json={
                "name": "Bad Email",
                "email": "not-an-email",
                "role": "member",
                "branch": "CSE",
                "academicYear": "2027",
            },
        )
        self.assertEqual(bad.status_code, 400)

        login_upper = self.client.post(
            "/api/auth/login",
            json={"email": "  CORE@ACM.COLLEGE.EDU ", "password": "CodeHub@123"},
        )
        self.assertEqual(login_upper.status_code, 200)

    def test_official_and_unofficial_member_tiers(self) -> None:
        core_token = self.login_as("core@acm.college.edu")["token"]
        headers = {"Authorization": f"Bearer {core_token}"}

        off_res = self.client.post(
            "/api/users",
            headers=headers,
            json={
                "name": "Official Mentee",
                "email": "mentee@college.edu",
                "role": "member",
                "branch": "CSE",
                "academicYear": "2027",
                "mentorId": "mentor-001",
                "password": "TempPass@1",
            },
        )
        self.assertEqual(off_res.status_code, 201, off_res.text)
        self.assertEqual(off_res.json()["user"]["membershipType"], "official")
        self.assertTrue(off_res.json()["user"]["mustChangePassword"])

        unoff_res = self.client.post(
            "/api/users",
            headers=headers,
            json={
                "name": "Basic Member",
                "email": "basic@college.edu",
                "role": "member",
                "branch": "IT",
                "academicYear": "2028",
            },
        )
        self.assertEqual(unoff_res.status_code, 201, unoff_res.text)
        self.assertEqual(unoff_res.json()["user"]["membershipType"], "unofficial")

        only_official = self.client.get(
            "/api/users?membershipType=official", headers=headers
        )
        self.assertEqual(only_official.status_code, 200)
        emails = [u["email"] for u in only_official.json()["items"]]
        self.assertEqual(emails, ["mentee@college.edu"])

    def test_temp_password_and_core_assisted_reset_flow(self) -> None:
        core_token = self.login_as("core@acm.college.edu")["token"]
        core_headers = {"Authorization": f"Bearer {core_token}"}

        created = self.client.post(
            "/api/users",
            headers=core_headers,
            json={
                "name": "Riya Singh",
                "email": "riya@college.edu",
                "role": "member",
                "branch": "CSE",
                "academicYear": "2027",
                "membershipType": "official",
                "password": "TempInit@1",
            },
        )
        self.assertEqual(created.status_code, 201)
        user_id = created.json()["user"]["id"]

        first_login = self.login_as("riya@college.edu", "TempInit@1")
        self.assertTrue(first_login["mustChangePassword"])
        old_token = first_login["token"]

        # Student changes temp password -> mustChangePassword clears
        changed = self.client.patch(
            "/api/auth/profile",
            headers={"Authorization": f"Bearer {old_token}"},
            json={"currentPassword": "TempInit@1", "newPassword": "MyOwnPass@99"},
        )
        self.assertEqual(changed.status_code, 200)
        self.assertFalse(changed.json()["user"]["mustChangePassword"])

        # Student forgets password -> Core notified at $0 cost
        forgot = self.client.post(
            "/api/auth/forgot-password", json={"email": "riya@college.edu"}
        )
        self.assertEqual(forgot.status_code, 200)
        notifs = self.client.get("/api/notifications", headers=core_headers).json()[
            "notifications"
        ]
        self.assertTrue(any(n["type"] == "password_reset_request" for n in notifs))

        # Core issues one-time temp password -> old session invalidated
        reset_res = self.client.post(
            f"/api/users/{user_id}/reset-password", headers=core_headers, json={}
        )
        self.assertEqual(reset_res.status_code, 200, reset_res.text)
        temp_pw = reset_res.json()["temporaryPassword"]
        self.assertTrue(len(temp_pw) >= 12)
        self.assertTrue(reset_res.json()["user"]["mustChangePassword"])

        stale_me = self.client.get(
            "/api/auth/me", headers={"Authorization": f"Bearer {old_token}"}
        )
        self.assertEqual(stale_me.status_code, 401)

        new_login = self.login_as("riya@college.edu", temp_pw)
        self.assertTrue(new_login["mustChangePassword"])

    def test_invite_core_resend_and_lifecycle(self) -> None:
        core_token = self.login_as("core@acm.college.edu")["token"]
        core_headers = {"Authorization": f"Bearer {core_token}"}

        # Creating core without password uses invite flow (no hardcoded password)
        core_invite = self.client.post(
            "/api/users",
            headers=core_headers,
            json={
                "name": "New Core",
                "email": "newcore@acm.college.edu",
                "role": "core",
                "branch": "CSE",
                "academicYear": "2026",
            },
        )
        self.assertEqual(core_invite.status_code, 201, core_invite.text)
        new_core_id = core_invite.json()["user"]["id"]
        self.assertEqual(core_invite.json()["user"]["status"], "invited")
        self.assertIsNotNone(core_invite.json()["inviteToken"])

        # Resend invite generates fresh token
        resent = self.client.post(
            f"/api/users/{new_core_id}/resend-invite", headers=core_headers
        )
        self.assertEqual(resent.status_code, 200)
        fresh_token = resent.json()["inviteToken"]

        accepted = self.client.post(
            "/api/auth/register-invite",
            json={"inviteToken": fresh_token, "password": "CoreStrong@1"},
        )
        self.assertEqual(accepted.status_code, 200, accepted.text)
        new_core_token = accepted.json()["token"]
        self.assertEqual(accepted.json()["user"]["status"], "active")

        # Core can update own profile fields
        prof = self.client.patch(
            "/api/auth/profile",
            headers={"Authorization": f"Bearer {new_core_token}"},
            json={"name": "Updated Core Name", "branch": "ECE"},
        )
        self.assertEqual(prof.status_code, 200)
        self.assertEqual(prof.json()["user"]["name"], "Updated Core Name")
        self.assertEqual(prof.json()["user"]["branch"], "ECE")

        # Cannot deactivate self
        self_deact = self.client.post(
            "/api/users/core-001/deactivate", headers=core_headers
        )
        self.assertEqual(self_deact.status_code, 400)

        # Deactivating mentor revokes their active session immediately
        mentor_token = self.login_as("mentor.a@acm.college.edu")["token"]
        deact = self.client.post(
            "/api/users/mentor-001/deactivate", headers=core_headers
        )
        self.assertEqual(deact.status_code, 200)
        self.assertEqual(
            self.client.get(
                "/api/auth/me", headers={"Authorization": f"Bearer {mentor_token}"}
            ).status_code,
            403,
        )

        act = self.client.post("/api/users/mentor-001/activate", headers=core_headers)
        self.assertEqual(act.status_code, 200)
        self.assertEqual(act.json()["user"]["status"], "active")

    def test_promote_to_core_and_demote_with_guards(self) -> None:
        core_token = self.login_as("core@acm.college.edu")["token"]
        core_headers = {"Authorization": f"Bearer {core_token}"}

        # Cannot demote the only active Core user or self
        self.assertEqual(
            self.client.post(
                "/api/users/core-001/demote-core",
                headers=core_headers,
                json={"targetRole": "mentor"},
            ).status_code,
            400,
        )

        # Promote mentor-001 to ACM Core
        prom = self.client.post("/api/users/mentor-001/promote-core", headers=core_headers)
        self.assertEqual(prom.status_code, 200, prom.text)
        self.assertEqual(prom.json()["core"]["role"], "core")

        # Promoted user logs in with full Core authority
        new_core_token = self.login_as("mentor.a@acm.college.edu")["token"]
        new_core_headers = {"Authorization": f"Bearer {new_core_token}"}
        club_res = self.client.get("/api/analytics/club", headers=new_core_headers)
        self.assertEqual(club_res.status_code, 200)

        # Core users list includes both Core members
        core_list = self.client.get("/api/users?role=core", headers=new_core_headers)
        self.assertEqual(core_list.status_code, 200)
        core_ids = {u["id"] for u in core_list.json()["items"]}
        self.assertEqual(core_ids, {"core-001", "mentor-001"})

        # Demote mentor-001 back to mentor using core-001 authority
        dem = self.client.post(
            "/api/users/mentor-001/demote-core",
            headers=core_headers,
            json={"targetRole": "mentor"},
        )
        self.assertEqual(dem.status_code, 200, dem.text)
        self.assertEqual(dem.json()["user"]["role"], "mentor")

        demoted_token = self.login_as("mentor.a@acm.college.edu")["token"]
        self.assertEqual(
            self.client.get(
                "/api/analytics/club",
                headers={"Authorization": f"Bearer {demoted_token}"},
            ).status_code,
            403,
        )

    def test_core_member_self_progress_and_profile_sync(self) -> None:
        core_token = self.login_as("core@acm.college.edu")["token"]
        core_headers = {"Authorization": f"Bearer {core_token}"}

        # Connect CP handles directly as Core (no approval needed, stays Core)
        conn = self.client.post(
            "/api/profiles/connect",
            headers=core_headers,
            json={"leetcode": "ananya_lc", "codeforces": "ananya_cf"},
        )
        self.assertEqual(conn.status_code, 200, conn.text)
        self.assertFalse(conn.json()["pendingApproval"])
        self.assertEqual(conn.json()["platforms"]["leetcode"], "ananya_lc")

        # Core user must not leak into student member list
        members_res = self.client.get("/api/users?role=member", headers=core_headers)
        self.assertNotIn("core-001", {u["id"] for u in members_res.json()["items"]})

        # Core can open own profile, stats, analytics, sync, and POTD auto-detect
        for path in (
            "/api/profiles/core-001",
            "/api/profiles/core-001/stats",
            "/api/analytics/member/core-001",
        ):
            r = self.client.get(path, headers=core_headers)
            self.assertEqual(r.status_code, 200, f"{path}: {r.text}")

        sync_res = self.client.post("/api/profiles/core-001/sync", headers=core_headers)
        self.assertEqual(sync_res.status_code, 200, sync_res.text)

        ad_res = self.client.post("/api/potd/auto-detect", headers=core_headers, json={})
        self.assertEqual(ad_res.status_code, 200, ad_res.text)

    def test_enrollment_id_validation_uniqueness_and_first_login_save(self) -> None:
        core_token = self.login_as("core@acm.college.edu")["token"]
        core_headers = {"Authorization": f"Bearer {core_token}"}

        # Create a member with a temporary password and no enrollmentId yet
        created = self.client.post(
            "/api/users",
            headers=core_headers,
            json={
                "name": "Arjun Mehta",
                "email": "arjun@acm.college.edu",
                "branch": "CSE",
                "academicYear": "2029",
                "password": "TempPass123",
            },
        )
        self.assertEqual(created.status_code, 201, created.text)

        # 1) User starts without enrollmentId -> login reports needsEnrollmentId=True
        member_login = self.login_as("arjun@acm.college.edu", "TempPass123")
        self.assertTrue(member_login["needsEnrollmentId"])
        member_headers = {"Authorization": f"Bearer {member_login['token']}"}

        # 2) Invalid formats rejected (400 Validation failed)
        for bad in ("bt25", "BT99CSE027", "BT25CSE000", "1225CSE027", "BT25C027"):
            res = self.client.patch(
                "/api/auth/profile",
                headers=member_headers,
                json={"enrollmentId": bad},
            )
            self.assertEqual(res.status_code, 400, f"{bad}: {res.text}")

        # 3) Valid Enrollment ID is normalized & saved across DB for member
        ok = self.client.patch(
            "/api/auth/profile",
            headers=member_headers,
            json={"enrollmentId": "  bt25cse027  "},
        )
        self.assertEqual(ok.status_code, 200, ok.text)
        self.assertEqual(ok.json()["user"]["enrollmentId"], "BT25CSE027")

        # Subsequent /me reflects enrollmentId stored in DB
        me = self.client.get("/api/auth/me", headers=member_headers)
        self.assertEqual(me.status_code, 200, me.text)
        self.assertFalse(me.json()["needsEnrollmentId"])
        self.assertEqual(me.json()["user"]["enrollmentId"], "BT25CSE027")

        # 4) Duplicate Enrollment ID across any role returns 409 Conflict
        dup_patch = self.client.patch(
            "/api/auth/profile",
            headers=core_headers,
            json={"enrollmentId": "bt25cse027"},
        )
        self.assertEqual(dup_patch.status_code, 409, dup_patch.text)

        # Core can save their own unique Enrollment ID (e.g. BT23CSE001)
        core_ok = self.client.patch(
            "/api/auth/profile",
            headers=core_headers,
            json={"enrollmentId": "bt23cse001"},
        )
        self.assertEqual(core_ok.status_code, 200, core_ok.text)
        self.assertEqual(core_ok.json()["user"]["enrollmentId"], "BT23CSE001")

        # Admin user creation validates & stores normalized Enrollment ID
        dup_create = self.client.post(
            "/api/users",
            headers=core_headers,
            json={
                "name": "Duplicate Roll",
                "email": "duproll@acm.college.edu",
                "branch": "CSE",
                "academicYear": "2029",
                "enrollmentId": "BT25CSE027",
            },
        )
        self.assertEqual(dup_create.status_code, 409, dup_create.text)

        mentor_create = self.client.post(
            "/api/users",
            headers=core_headers,
            json={
                "name": "New Mentor",
                "email": "newmentor.enroll@acm.college.edu",
                "branch": "ECE",
                "academicYear": "2027",
                "role": "mentor",
                "enrollmentId": "bt24ece014",
            },
        )
        self.assertEqual(mentor_create.status_code, 201, mentor_create.text)
        self.assertEqual(mentor_create.json()["user"]["enrollmentId"], "BT24ECE014")

        # Invite creation & redemption work cleanly when enrollmentId is omitted/blank
        invited = self.client.post(
            "/api/users",
            headers=core_headers,
            json={
                "name": "Invited Optional",
                "email": "invite.optional@acm.college.edu",
                "branch": "CSE",
                "academicYear": "2029",
            },
        )
        self.assertEqual(invited.status_code, 201, invited.text)
        self.assertIsNone(invited.json()["user"]["enrollmentId"])
        accept = self.client.post(
            "/api/auth/register-invite",
            json={
                "inviteToken": invited.json()["inviteToken"],
                "password": "UserPass123",
                "enrollmentId": "",
            },
        )
        self.assertEqual(accept.status_code, 200, accept.text)
        self.assertIsNone(accept.json()["user"].get("enrollmentId"))

        # Invite without email + enrollmentId -> both prompted and saved on first login
        no_email_invite = self.client.post(
            "/api/users",
            headers=core_headers,
            json={
                "name": "No Email Invite",
                "branch": "CSE",
                "academicYear": "2029",
            },
        )
        self.assertEqual(no_email_invite.status_code, 201, no_email_invite.text)
        self.assertEqual(no_email_invite.json()["user"]["email"], "")

        activated = self.client.post(
            "/api/auth/register-invite",
            json={
                "inviteToken": no_email_invite.json()["inviteToken"],
                "password": "FirstLoginPass1",
            },
        )
        self.assertEqual(activated.status_code, 200, activated.text)
        self.assertTrue(activated.json()["needsEmail"])
        self.assertTrue(activated.json()["needsEnrollmentId"])

        first_headers = {"Authorization": f"Bearer {activated.json()['token']}"}
        # Claiming reserved main admin email rejected (403), duplicate normal email rejected (409)
        reserved_email_patch = self.client.patch(
            "/api/auth/profile",
            headers=first_headers,
            json={"email": "core@acm.college.edu", "enrollmentId": "BT25CSE099"},
        )
        self.assertEqual(reserved_email_patch.status_code, 403, reserved_email_patch.text)
        dup_email_patch = self.client.patch(
            "/api/auth/profile",
            headers=first_headers,
            json={"email": "mentor.a@acm.college.edu", "enrollmentId": "BT25CSE099"},
        )
        self.assertEqual(dup_email_patch.status_code, 409, dup_email_patch.text)

        # Save both email & enrollmentId on first login -> subsequent login with new email succeeds
        onboarded = self.client.patch(
            "/api/auth/profile",
            headers=first_headers,
            json={"email": "no.email.member@acm.college.edu", "enrollmentId": "bt25cse099"},
        )
        self.assertEqual(onboarded.status_code, 200, onboarded.text)
        self.assertEqual(onboarded.json()["user"]["email"], "no.email.member@acm.college.edu")
        self.assertEqual(onboarded.json()["user"]["enrollmentId"], "BT25CSE099")

        relogin = self.login_as("no.email.member@acm.college.edu", "FirstLoginPass1")
        self.assertFalse(relogin["needsEmail"])
        self.assertFalse(relogin["needsEnrollmentId"])

        # Cancelling an unaccepted invite deletes the pending account & invalidates token
        to_cancel = self.client.post(
            "/api/users",
            headers=core_headers,
            json={
                "name": "Cancel Me",
                "email": "cancel.me@acm.college.edu",
                "branch": "CSE",
                "academicYear": "2029",
                "enrollmentId": "BT25CSE088",
            },
        )
        self.assertEqual(to_cancel.status_code, 201, to_cancel.text)
        cancel_uid = to_cancel.json()["user"]["id"]
        cancel_token = to_cancel.json()["inviteToken"]

        # Active user cannot be invite-cancelled
        active_cancel = self.client.post(
            f"/api/users/{activated.json()['user']['id']}/cancel-invite",
            headers=core_headers,
        )
        self.assertEqual(active_cancel.status_code, 400, active_cancel.text)

        cancelled = self.client.post(
            f"/api/users/{cancel_uid}/cancel-invite",
            headers=core_headers,
        )
        self.assertEqual(cancelled.status_code, 200, cancelled.text)
        self.assertTrue(cancelled.json()["ok"])

        # Cancelled invite token cannot be redeemed, and email + enrollmentId are freed
        redeem_cancelled = self.client.post(
            "/api/auth/register-invite",
            json={"inviteToken": cancel_token, "password": "Password123"},
        )
        self.assertEqual(redeem_cancelled.status_code, 400, redeem_cancelled.text)

        reinvited = self.client.post(
            "/api/users",
            headers=core_headers,
            json={
                "name": "Reinvited User",
                "email": "cancel.me@acm.college.edu",
                "branch": "CSE",
                "academicYear": "2029",
                "enrollmentId": "BT25CSE088",
            },
        )
        self.assertEqual(reinvited.status_code, 201, reinvited.text)

    def test_main_admin_only_endpoints_blocked_for_other_core_members(self) -> None:
        main_login = self.login_as("core@acm.college.edu")
        self.assertTrue(main_login["isMainAdmin"])
        main_headers = {"Authorization": f"Bearer {main_login['token']}"}

        # Promote mentor.a to secondary Core member
        prom = self.client.post(
            "/api/users/mentor-001/promote-core",
            headers=main_headers,
        )
        self.assertEqual(prom.status_code, 200, prom.text)

        secondary_login = self.login_as("mentor.a@acm.college.edu")
        self.assertFalse(secondary_login["isMainAdmin"])
        secondary_headers = {"Authorization": f"Bearer {secondary_login['token']}"}

        # Main admin accesses batches, settings, audit-logs, overview
        for path in (
            "/api/admin/overview",
            "/api/admin/batches",
            "/api/admin/settings",
            "/api/admin/audit-logs",
        ):
            self.assertEqual(
                self.client.get(path, headers=main_headers).status_code,
                200,
                f"Expected 200 for main admin on {path}",
            )
            self.assertEqual(
                self.client.get(path, headers=secondary_headers).status_code,
                403,
                f"Expected 403 for secondary core on {path}",
            )

        self.assertEqual(
            self.client.post(
                "/api/admin/batches",
                headers=secondary_headers,
                json={
                    "name": "Unauthorized Batch",
                    "academicYear": "2028",
                    "semester": "Spring 2028",
                    "startDate": "2028-01-10",
                    "endDate": "2028-05-10",
                    "active": False,
                },
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.patch(
                "/api/admin/settings",
                headers=secondary_headers,
                json={},
            ).status_code,
            403,
        )
        # Secondary Core still retains general Core capabilities (e.g. /api/analytics/club)
        self.assertEqual(
            self.client.get("/api/analytics/club", headers=secondary_headers).status_code,
            200,
        )

    def test_profile_year_field_1st_to_4th_updates_leaderboard(self) -> None:
        core_token = self.login_as("core@acm.college.edu")["token"]
        core_headers = {"Authorization": f"Bearer {core_token}"}

        created = self.client.post(
            "/api/users",
            headers=core_headers,
            json={
                "name": "Senior Member",
                "email": "senior@acm.college.edu",
                "branch": "CSE",
                "academicYear": "2027",
                "year": "4th",
                "password": "UserPass123",
            },
        )
        self.assertEqual(created.status_code, 201, created.text)
        uid = created.json()["user"]["id"]
        self.assertEqual(created.json()["user"]["year"], "4th")

        lb4 = self.client.get("/api/leaderboard?type=acm-overall&year=4th", headers=core_headers)
        self.assertEqual(lb4.status_code, 200, lb4.text)
        self.assertEqual([e["memberId"] for e in lb4.json()["entries"]], [uid])

        # Invalid year value rejected
        bad = self.client.patch(
            f"/api/users/{uid}",
            headers=core_headers,
            json={"year": "5th"},
        )
        self.assertEqual(bad.status_code, 400, bad.text)

        # Non-core users cannot change their own study year once set (prevents year-isolation bypass)
        user_token = self.login_as("senior@acm.college.edu", "UserPass123")["token"]
        self_upd = self.client.patch(
            "/api/auth/profile",
            headers={"Authorization": f"Bearer {user_token}"},
            json={"year": "3rd"},
        )
        self.assertEqual(self_upd.status_code, 403, self_upd.text)

        # Core updating user's year moves user into 3rd year leaderboard
        upd = self.client.patch(
            f"/api/users/{uid}",
            headers=core_headers,
            json={"year": "3rd"},
        )
        self.assertEqual(upd.status_code, 200, upd.text)
        self.assertEqual(upd.json()["user"]["year"], "3rd")

        lb4_after = self.client.get("/api/leaderboard?type=acm-overall&year=4th", headers=core_headers)
        self.assertEqual(lb4_after.json()["entries"], [])
        lb3_after = self.client.get("/api/leaderboard?type=acm-overall&year=3rd", headers=core_headers)
        self.assertEqual([e["memberId"] for e in lb3_after.json()["entries"]], [uid])

    def test_main_admin_can_post_overview_notice_to_all_club_members(self) -> None:
        main_headers = {
            "Authorization": f"Bearer {self.login_as('core@acm.college.edu')['token']}"
        }
        # Promote mentor.a to secondary Core and create an active member
        self.assertEqual(
            self.client.post(
                "/api/users/mentor-001/promote-core", headers=main_headers
            ).status_code,
            200,
        )
        member_res = self.client.post(
            "/api/users",
            headers=main_headers,
            json={
                "name": "Club Member One",
                "email": "member.one@acm.college.edu",
                "branch": "CSE",
                "academicYear": "2028",
                "password": "UserPass123",
            },
        )
        self.assertEqual(member_res.status_code, 201, member_res.text)

        secondary_headers = {
            "Authorization": f"Bearer {self.login_as('mentor.a@acm.college.edu')['token']}"
        }
        member_headers = {
            "Authorization": f"Bearer {self.login_as('member.one@acm.college.edu', 'UserPass123')['token']}"
        }

        # Secondary Core and Members cannot access admin notice endpoints
        for headers in (secondary_headers, member_headers):
            self.assertEqual(
                self.client.get("/api/admin/notices", headers=headers).status_code,
                403,
            )
            self.assertEqual(
                self.client.post(
                    "/api/admin/notices",
                    headers=headers,
                    json={"title": "Blocked Notice", "message": "Should fail"},
                ).status_code,
                403,
            )

        # Whitespace-only notice rejected
        bad = self.client.post(
            "/api/admin/notices",
            headers=main_headers,
            json={"title": "   ", "message": "   "},
        )
        self.assertEqual(bad.status_code, 400, bad.text)

        # Main administrative account posts a notice to all club members
        posted = self.client.post(
            "/api/admin/notices",
            headers=main_headers,
            json={
                "title": "Mandatory Coding Session",
                "message": "Report to Auditorium at 5 PM today.",
            },
        )
        self.assertEqual(posted.status_code, 201, posted.text)
        notif = posted.json()["notification"]
        self.assertEqual(notif["recipientId"], "all")
        self.assertEqual(notif["type"], "announcement")
        self.assertEqual(notif["title"], "Mandatory Coding Session")

        # Visible in admin notices feed and every club member's /notifications feed
        admin_list = self.client.get("/api/admin/notices", headers=main_headers)
        self.assertEqual(admin_list.status_code, 200)
        self.assertTrue(
            any(n["id"] == notif["id"] for n in admin_list.json()["notices"])
        )

        for headers in (main_headers, secondary_headers, member_headers):
            feed = self.client.get("/api/notifications", headers=headers)
            self.assertEqual(feed.status_code, 200)
            self.assertTrue(
                any(
                    n["id"] == notif["id"]
                    and n["message"] == "Report to Auditorium at 5 PM today."
                    for n in feed.json()["notifications"]
                )
            )

    def test_register_invite_conflict_preserves_token_and_reset_clears_temp_flag(self) -> None:
        core_headers = {
            "Authorization": f"Bearer {self.login_as('core@acm.college.edu')['token']}"
        }
        # 1) Create invited user with pending email, try registering with already-taken email
        inv = self.client.post(
            "/api/users",
            headers=core_headers,
            json={
                "name": "Pending Email Member",
                "role": "member",
                "branch": "CSE",
                "academicYear": "2028",
            },
        )
        self.assertEqual(inv.status_code, 201, inv.text)
        invite_token = inv.json()["inviteToken"]

        reserved = self.client.post(
            "/api/auth/register-invite",
            json={
                "inviteToken": invite_token,
                "password": "UserPass@123",
                "email": "core@acm.college.edu",
            },
        )
        self.assertEqual(reserved.status_code, 403, reserved.text)

        conflict = self.client.post(
            "/api/auth/register-invite",
            json={
                "inviteToken": invite_token,
                "password": "UserPass@123",
                "email": "mentor.a@acm.college.edu",
            },
        )
        self.assertEqual(conflict.status_code, 409, conflict.text)

        # Invite token must still be valid for retry with a unique email
        ok = self.client.post(
            "/api/auth/register-invite",
            json={
                "inviteToken": invite_token,
                "password": "UserPass@123",
                "email": "pending.fixed@college.edu",
            },
        )
        self.assertEqual(ok.status_code, 200, ok.text)

        # 2) Temp-password user who resets via token has mustChangePassword cleared
        temp_user = self.client.post(
            "/api/users",
            headers=core_headers,
            json={
                "name": "Temp Reset User",
                "email": "tempreset@college.edu",
                "role": "member",
                "branch": "CSE",
                "academicYear": "2028",
                "password": "TempInit@1",
            },
        )
        self.assertEqual(temp_user.status_code, 201, temp_user.text)

        forgot = self.client.post(
            "/api/auth/forgot-password", json={"email": "tempreset@college.edu"}
        )
        self.assertEqual(forgot.status_code, 200)
        reset_token = forgot.json()["devResetToken"]

        reset = self.client.post(
            "/api/auth/reset-password",
            json={"token": reset_token, "password": "BrandNew@123"},
        )
        self.assertEqual(reset.status_code, 200, reset.text)

        after_login = self.login_as("tempreset@college.edu", "BrandNew@123")
        self.assertFalse(after_login["mustChangePassword"])
