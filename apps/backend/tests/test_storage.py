from __future__ import annotations

import shutil
import tempfile
import unittest

from app.storage import ConflictError, LocalFileStorageService, NotFoundError


class TestLocalFileStorage(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp_dir = tempfile.mkdtemp(prefix="acm-codehub-storage-")
        self.storage = LocalFileStorageService(self.tmp_dir, cache_ttl_ms=1000)

    async def asyncTearDown(self) -> None:
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    async def test_write_read_sha_and_update_json(self) -> None:
        sha1 = await self.storage.write("users/sample.json", {"count": 1})
        read_back = await self.storage.read_json("users/sample.json")
        self.assertIsNotNone(read_back)
        assert read_back is not None
        self.assertEqual(read_back.data, {"count": 1})
        self.assertEqual(read_back.sha, sha1)

        with self.assertRaises(ConflictError):
            await self.storage.write("users/sample.json", {"count": 2}, expected_sha="bad")

        res = await self.storage.update_json(
            "users/sample.json",
            lambda curr: {"count": (curr or {}).get("count", 0) + 1},
        )
        self.assertEqual(res["data"], {"count": 2})

        files = await self.storage.list("users")
        self.assertEqual(files, ["users/sample.json"])

        with self.assertRaises(NotFoundError):
            await self.storage.write("users/missing.json", {"x": 1}, expected_sha="abc")
