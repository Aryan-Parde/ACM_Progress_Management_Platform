from __future__ import annotations

import json
import os
import shutil
import tempfile
import unittest
from typing import Any, Dict, List

import httpx
from fastapi.testclient import TestClient

from app.config import AppConfig, GitHubConfig
from app.db import create_db_engine
from app.main import create_app
from app.services.redis_client import UpstashRedisClient
from app.storage import LocalFileStorageService, SqlAlchemyStorageService


class FakeUpstashTransport(httpx.AsyncBaseTransport):
    """In-memory mock of the Upstash Redis REST API for deterministic tests."""

    def __init__(self, fail: bool = False) -> None:
        self.fail = fail
        self.store: Dict[str, str] = {}
        self.ttls: Dict[str, int] = {}
        self.calls: List[Any] = []

    def _exec(self, cmd: List[Any]) -> Dict[str, Any]:
        op = str(cmd[0]).upper()
        if op == "PING":
            return {"result": "PONG"}
        if op == "GET":
            return {"result": self.store.get(str(cmd[1]))}
        if op == "SET":
            key, val = str(cmd[1]), str(cmd[2])
            self.store[key] = val
            if len(cmd) >= 5 and str(cmd[3]).upper() == "EX":
                self.ttls[key] = int(cmd[4])
            return {"result": "OK"}
        if op == "UNLINK":
            removed = 0
            for k in cmd[1:]:
                if str(k) in self.store:
                    del self.store[str(k)]
                    self.ttls.pop(str(k), None)
                    removed += 1
            return {"result": removed}
        if op == "INCR":
            key = str(cmd[1])
            nxt = int(self.store.get(key, "0")) + 1
            self.store[key] = str(nxt)
            return {"result": nxt}
        if op == "EXPIRE":
            key = str(cmd[1])
            if key in self.store:
                self.ttls[key] = int(cmd[2])
                return {"result": 1}
            return {"result": 0}
        return {"error": f"Unsupported command {op}"}

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        if self.fail:
            raise httpx.ConnectError("mock network failure", request=request)
        if request.headers.get("Authorization") != "Bearer test-token":
            return httpx.Response(401, json={"error": "WRONGPASS"})
        body = json.loads(request.content.decode("utf-8"))
        self.calls.append((request.url.path, body))
        if request.url.path.endswith("/pipeline"):
            return httpx.Response(200, json=[self._exec(c) for c in body])
        return httpx.Response(200, json=self._exec(body))


class TestUpstashRedisClient(unittest.IsolatedAsyncioTestCase):
    async def test_commands_pipeline_and_fail_open(self) -> None:
        transport = FakeUpstashTransport()
        redis = UpstashRedisClient(
            "https://mock.upstash.io",
            "test-token",
            transport=transport,
        )
        try:
            self.assertTrue(await redis.ping())

            k = redis.key("doc", "users/core.json")
            self.assertEqual(k, "acm:doc:users/core.json")
            self.assertTrue(await redis.set_json(k, {"ok": True}, ttl_seconds=30))
            self.assertEqual(await redis.get_json(k), {"ok": True})
            self.assertGreaterEqual(transport.ttls[k], 28)

            self.assertFalse(await redis.set_json(k, {"big": "x" * 200}, max_bytes=50))
            self.assertEqual(await redis.unlink([k, k, "acm:missing"]), 1)
            self.assertIsNone(await redis.get_json(k))

            for idx in range(3):
                allowed, remaining, _ = await redis.check_rate_limit(
                    "ip:127.0.0.1", limit=2, window_seconds=60
                )
                if idx < 2:
                    self.assertTrue(allowed)
                    self.assertEqual(remaining, 1 - idx)
                else:
                    self.assertFalse(allowed)
                    self.assertEqual(remaining, 0)

            # Fail-open behavior when Upstash is unreachable
            transport.fail = True
            self.assertFalse(await redis.ping())
            self.assertIsNone(await redis.get_json(k))
            allowed, _, _ = await redis.check_rate_limit("ip:127.0.0.1", limit=2)
            self.assertTrue(allowed)
        finally:
            await redis.aclose()


class TestRedisStorageAndApiIntegration(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp_dir = tempfile.mkdtemp(prefix="acm-codehub-redis-")
        self.db_path = os.path.join(self.tmp_dir, "test.db")
        self.engine = create_db_engine(f"sqlite:///{self.db_path}")
        self.transport = FakeUpstashTransport()
        self.redis = UpstashRedisClient(
            "https://mock.upstash.io",
            "test-token",
            transport=self.transport,
        )
        self.storage = SqlAlchemyStorageService(
            self.engine, cache_ttl_ms=5_000, redis_client=self.redis
        )

    async def asyncTearDown(self) -> None:
        await self.redis.aclose()
        self.engine.dispose()
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    async def test_l2_redis_cache_read_and_invalidation(self) -> None:
        await self.storage.write("users/members/m1.json", {"name": "Alice"})
        self.storage.cache.clear()

        # Populates L2 cache on DB read
        first = await self.storage.read_json("users/members/m1.json")
        self.assertIsNotNone(first)
        assert first is not None
        self.assertEqual(first.data["name"], "Alice")
        self.assertIn("acm:doc:users/members/m1.json", self.transport.store)

        # Served from L2 even after L1 clear
        self.storage.cache.clear()
        second = await self.storage.read_json("users/members/m1.json")
        self.assertIsNotNone(second)
        assert second is not None
        self.assertEqual(second.data["name"], "Alice")

        # List & prefix reads hydrate L2 and write invalidates them
        self.assertEqual(
            await self.storage.list("users/members"), ["users/members/m1.json"]
        )
        self.assertIn("acm:list:users/members", self.transport.store)
        await self.storage.write(
            "users/members/m1.json",
            {"name": "Alice Updated"},
            expected_sha=second.sha,
        )
        self.assertNotIn("acm:doc:users/members/m1.json", self.transport.store)
        self.assertNotIn("acm:list:users/members", self.transport.store)

    def test_health_and_rate_limit_middleware(self) -> None:
        data_dir = os.path.join(self.tmp_dir, "data")
        auth_dir = os.path.join(self.tmp_dir, "auth")
        local_store = LocalFileStorageService(data_dir, cache_ttl_ms=1000)
        cfg = AppConfig(
            port=4000,
            node_env="test",
            frontend_url="http://localhost:5173",
            jwt_secret="test-secret",
            storage_driver="local",
            data_dir=data_dir,
            auth_store_dir=auth_dir,
            github=GitHubConfig(token="", owner="", repo="", branch="main"),
            enable_cron=False,
            allow_live_cp_fetch=False,
        )
        app = create_app(config=cfg, storage=local_store, redis_client=self.redis)
        with TestClient(app) as client:
            res = client.get("/api/health")
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.json()["redis"], "connected")

            # Simulate 300 prior hits in current window for testclient IP
            rl_keys = [k for k in self.transport.store if k.startswith("acm:rl:ip:")]
            self.assertTrue(rl_keys)
            self.transport.store[rl_keys[0]] = "300"

            blocked = client.get("/api/health")
            self.assertEqual(blocked.status_code, 429)
            self.assertIn("Retry-After", blocked.headers)

    async def test_disable_cache_bypasses_l1_and_l2(self) -> None:
        uncached = SqlAlchemyStorageService(
            self.engine,
            cache_ttl_ms=0,
            redis_client=self.redis,
            enable_cache=False,
        )
        await uncached.write("users/members/m2.json", {"name": "Bob"})
        calls_before = len(self.transport.calls)
        got = await uncached.read_json("users/members/m2.json")
        self.assertIsNotNone(got)
        assert got is not None
        self.assertEqual(got.data["name"], "Bob")
        self.assertIsNone(uncached.cache.get("file:users/members/m2.json"))
        self.assertNotIn("acm:doc:users/members/m2.json", self.transport.store)
        self.assertEqual(len(self.transport.calls), calls_before)
