from __future__ import annotations

import os
import shutil
import tempfile
import unittest

from app.db import create_db_engine
from app.services import SqlAlchemyAuthStore, hash_password
from app.storage import ConflictError, NotFoundError, SqlAlchemyStorageService


class TestSqlAlchemyStorageAndAuth(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp_dir = tempfile.mkdtemp(prefix="acm-codehub-sql-")
        db_path = os.path.join(self.tmp_dir, "test.db")
        self.engine = create_db_engine(f"sqlite:///{db_path}")
        self.storage = SqlAlchemyStorageService(self.engine, cache_ttl_ms=1000)
        self.auth_store = SqlAlchemyAuthStore(
            self.engine, "test-jwt-secret", create_tables=False
        )

    async def asyncTearDown(self) -> None:
        self.engine.dispose()
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    async def test_storage_crud_sha_and_list(self) -> None:
        sha1 = await self.storage.write("users/members/m1.json", {"name": "Alice"})
        read_back = await self.storage.read_json("users/members/m1.json")
        self.assertIsNotNone(read_back)
        assert read_back is not None
        self.assertEqual(read_back.data["name"], "Alice")
        self.assertEqual(read_back.sha, sha1)

        with self.assertRaises(ConflictError):
            await self.storage.write(
                "users/members/m1.json", {"name": "Bob"}, expected_sha="bad-sha"
            )

        updated = await self.storage.update_json(
            "users/members/m1.json",
            lambda curr: {**(curr or {}), "active": True},
        )
        self.assertTrue(updated["data"]["active"])

        self.assertEqual(
            await self.storage.list("users/members"), ["users/members/m1.json"]
        )

        with self.assertRaises(NotFoundError):
            await self.storage.write("users/missing.json", {"x": 1}, expected_sha="x")

    async def test_auth_store_credentials_and_revocation(self) -> None:
        await self.auth_store.upsert_credential(
            {
                "userId": "u1",
                "email": "u1@example.com",
                "passwordHash": hash_password("Secret123!"),
                "role": "member",
                "emailVerified": True,
                "updatedAt": "2026-12-10T00:00:00Z",
            }
        )
        found = await self.auth_store.find_by_email("U1@example.com")
        self.assertIsNotNone(found)
        assert found is not None
        self.assertEqual(found["userId"], "u1")

        tok = self.auth_store.sign_token(
            {"sub": "u1", "email": "u1@example.com", "role": "member"}
        )
        payload = await self.auth_store.verify_token(tok)
        self.assertIsNotNone(payload)
        assert payload is not None
        await self.auth_store.revoke_token(payload["jti"])
        # Repeating revocation (e.g. concurrent logout calls) must be idempotent
        await self.auth_store.revoke_token(payload["jti"])
        self.assertIsNone(await self.auth_store.verify_token(tok))
