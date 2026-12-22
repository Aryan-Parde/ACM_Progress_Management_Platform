from __future__ import annotations

import json
import os
import shutil
import tempfile
import unittest
from typing import Any, Dict, List, Optional, Tuple

import httpx
from fastapi.testclient import TestClient

from app.config import AppConfig, GitHubConfig
from app.db import create_db_engine
from app.main import create_app
from app.services import DataRepository, LeaderboardService, SqlAlchemyAuthStore
from app.services.redis_client import (
    TcpRedisClient,
    UpstashRedisClient,
    create_redis_client,
)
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

        # List & prefix reads hydrate L2 (compressed for prefix) and write invalidates them
        self.assertEqual(
            await self.storage.list("users/members"), ["users/members/m1.json"]
        )
        self.assertIn("acm:list:users/members", self.transport.store)
        pref_rows = await self.storage.read_prefix_json("users/members")
        self.assertEqual(len(pref_rows), 1)
        self.assertTrue(
            str(self.transport.store.get("acm:prefix:users/members", "")).startswith("z:")
        )
        await self.storage.write(
            "users/members/m1.json",
            {"name": "Alice Updated"},
            expected_sha=second.sha,
        )
        self.assertNotIn("acm:doc:users/members/m1.json", self.transport.store)
        self.assertNotIn("acm:list:users/members", self.transport.store)
        self.assertNotIn("acm:prefix:users/members", self.transport.store)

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
            self.assertNotIn("redisProvider", res.json())

            # Auth / write endpoints use distributed Redis rate limiting
            client.post("/api/auth/login", json={"email": "x@y.com", "password": "bad"})
            rl_keys = [k for k in self.transport.store if k.startswith("acm:rl:auth:")]
            self.assertTrue(rl_keys)
            self.transport.store[rl_keys[0]] = "20"

            blocked = client.post("/api/auth/login", json={"email": "x@y.com", "password": "bad"})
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


class _FakeTcpPipeline:
    """In-memory mock of redis.asyncio pipeline(transaction=False)."""

    def __init__(self, client: "FakeTcpRedis") -> None:
        self._client = client
        self._ops: List[Tuple[str, Tuple[Any, ...]]] = []

    def incr(self, key: str) -> "_FakeTcpPipeline":
        self._ops.append(("incr", (key,)))
        return self

    def expire(self, key: str, seconds: int) -> "_FakeTcpPipeline":
        self._ops.append(("expire", (key, seconds)))
        return self

    async def execute(self) -> List[Any]:
        if self._client.fail:
            raise ConnectionError("Redis Cloud connection error")
        results: List[Any] = []
        for op, args in self._ops:
            if op == "incr":
                k = str(args[0])
                current = int(self._client.store.get(k, "0")) + 1
                self._client.store[k] = str(current)
                results.append(current)
            elif op == "expire":
                k, ttl = str(args[0]), int(args[1])
                self._client.ttls[k] = ttl
                results.append(True)
        return results


class FakeTcpRedis:
    """In-memory mock of redis.asyncio.Redis for deterministic Redis Cloud tests."""

    def __init__(self, fail: bool = False) -> None:
        self.fail = fail
        self.closed = False
        self.store: Dict[str, str] = {}
        self.ttls: Dict[str, int] = {}

    async def ping(self) -> bool:
        if self.fail:
            raise ConnectionError("Redis Cloud unreachable")
        return True

    async def get(self, key: str) -> Optional[str]:
        if self.fail:
            raise ConnectionError("Redis Cloud unreachable")
        return self.store.get(key)

    async def set(self, key: str, value: str, ex: Optional[int] = None) -> bool:
        if self.fail:
            raise ConnectionError("Redis Cloud unreachable")
        self.store[key] = value
        if ex is not None:
            self.ttls[key] = int(ex)
        return True

    async def unlink(self, *keys: str) -> int:
        if self.fail:
            raise ConnectionError("Redis Cloud unreachable")
        removed = 0
        for k in keys:
            if k in self.store:
                del self.store[k]
                self.ttls.pop(k, None)
                removed += 1
        return removed

    def pipeline(self, transaction: bool = False) -> _FakeTcpPipeline:
        return _FakeTcpPipeline(self)

    async def aclose(self) -> None:
        self.closed = True


class TestTcpRedisClient(unittest.IsolatedAsyncioTestCase):
    async def test_commands_pipeline_and_fail_open(self) -> None:
        fake = FakeTcpRedis()
        redis = TcpRedisClient(
            "redis://default:secret@redis-12345.c1.us-east-1-2.ec2.cloud.redislabs.com:12345",
            client_factory=lambda: fake,
        )
        try:
            self.assertTrue(redis.enabled)
            self.assertEqual(redis.mode, "redis-cloud")
            self.assertTrue(await redis.ping())

            k = redis.key("doc", "users/core.json")
            self.assertEqual(k, "acm:doc:users/core.json")
            self.assertTrue(await redis.set_json(k, {"ok": True}, ttl_seconds=30))
            self.assertEqual(await redis.get_json(k), {"ok": True})
            self.assertGreaterEqual(fake.ttls[k], 28)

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

            # Fail-open behavior when Redis Cloud is unreachable
            fake.fail = True
            self.assertFalse(await redis.ping())
            self.assertIsNone(await redis.get_json(k))
            self.assertFalse(await redis.set_json(k, {"ok": True}, ttl_seconds=30))
            self.assertEqual(await redis.unlink([k]), 0)
            allowed, _, _ = await redis.check_rate_limit("ip:127.0.0.1", limit=2)
            self.assertTrue(allowed)
        finally:
            await redis.aclose()
        self.assertTrue(fake.closed)


class TestCreateRedisClientSelection(unittest.TestCase):
    def _base_config(self, **overrides: Any) -> AppConfig:
        kwargs: Dict[str, Any] = dict(
            port=4000,
            node_env="test",
            frontend_url="http://localhost:5173",
            jwt_secret="test-secret",
            storage_driver="local",
            data_dir="/tmp/data",
            auth_store_dir="/tmp/auth",
            github=GitHubConfig(token="", owner="", repo="", branch="main"),
            enable_cron=False,
            allow_live_cp_fetch=False,
        )
        kwargs.update(overrides)
        return AppConfig(**kwargs)

    def test_prefers_redis_url_over_upstash_rest(self) -> None:
        cfg = self._base_config(
            redis_url="redis://default:pw@example.cloud.redislabs.com:12345",
            upstash_redis_rest_url="https://mock.upstash.io",
            upstash_redis_rest_token="token",
        )
        client = create_redis_client(cfg)
        self.assertIsInstance(client, TcpRedisClient)
        self.assertTrue(client.enabled)
        self.assertEqual(client.mode, "redis-cloud")

    def test_falls_back_to_upstash_when_redis_url_empty(self) -> None:
        cfg = self._base_config(
            redis_url="",
            upstash_redis_rest_url="https://mock.upstash.io",
            upstash_redis_rest_token="token",
        )
        client = create_redis_client(cfg)
        self.assertIsInstance(client, UpstashRedisClient)
        self.assertTrue(client.enabled)
        self.assertEqual(client.mode, "upstash-rest")

    def test_disabled_when_no_credentials(self) -> None:
        cfg = self._base_config(
            redis_url="",
            upstash_redis_rest_url="",
            upstash_redis_rest_token="",
        )
        client = create_redis_client(cfg)
        self.assertFalse(client.enabled)


class TestAuthAndLeaderboardLatencyOptimizations(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp_dir = tempfile.mkdtemp(prefix="acm-codehub-opt-")
        self.db_path = os.path.join(self.tmp_dir, "opt.db")
        self.engine = create_db_engine(f"sqlite:///{self.db_path}")
        self.fake_tcp = FakeTcpRedis()
        self.redis = TcpRedisClient(
            "redis://default:pw@example.cloud.redislabs.com:12345",
            client_factory=lambda: self.fake_tcp,
        )
        self.storage = SqlAlchemyStorageService(
            self.engine,
            cache_ttl_ms=5000,
            redis_client=self.redis,
            enable_cache=True,
        )
        self.repo = DataRepository(self.storage)
        self.auth_store = SqlAlchemyAuthStore(
            self.engine,
            "test-secret",
            redis_client=self.redis,
            enable_cache=True,
        )
        self.lb = LeaderboardService(
            self.repo,
            redis_client=self.redis,
            enable_cache=True,
        )

    async def asyncTearDown(self) -> None:
        await self.redis.aclose()
        self.engine.dispose()
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    async def test_revoked_token_cache_and_invalidation(self) -> None:
        self.assertFalse(await self.auth_store.is_token_revoked("jti-1"))
        self.assertIn("acm:auth:revoked:set", self.fake_tcp.store)

        # Served from Redis cache without hitting Postgres
        self.fake_tcp.store["acm:auth:revoked:set"] = json.dumps(["jti-cached"])
        self.assertTrue(await self.auth_store.is_token_revoked("jti-cached"))
        self.assertFalse(await self.auth_store.is_token_revoked("jti-1"))

        # Revoking in DB immediately unlinks Redis key and reports revoked
        await self.auth_store.revoke_token("jti-1")
        self.assertNotIn("acm:auth:revoked:set", self.fake_tcp.store)
        self.assertTrue(await self.auth_store.is_token_revoked("jti-1"))

    async def test_get_user_by_id_avoids_uncached_member_probe_for_core_and_mentor(self) -> None:
        await self.storage.write(
            "users/core.json",
            [{"id": "core-001", "name": "Core", "email": "c@x.com", "status": "active"}],
        )
        await self.storage.write(
            "users/mentors.json",
            [
                {"id": "mentor-001", "name": "M1", "email": "m1@x.com", "status": "active"},
                {"id": "mentor-linked", "name": "M2", "email": "m2@x.com", "status": "active"},
            ],
        )
        await self.storage.write(
            "users/members/mentor-linked.json",
            {
                "id": "mentor-linked",
                "name": "M2",
                "email": "m2@x.com",
                "role": "mentor",
                "alsoMember": True,
                "branch": "CSE",
                "academicYear": "2026",
                "platforms": {"leetcode": "m2_lc"},
                "status": "active",
            },
        )

        # Track read_json calls
        orig_read_json = self.storage.read_json
        read_paths: List[str] = []

        async def tracked_read_json(path: str):
            read_paths.append(path)
            return await orig_read_json(path)

        self.storage.read_json = tracked_read_json  # type: ignore[method-assign]

        core_u = await self.repo.get_user_by_id("core-001")
        mentor_u = await self.repo.get_user_by_id("mentor-001")
        linked_u = await self.repo.get_user_by_id("mentor-linked")

        self.assertIsNotNone(core_u)
        assert core_u is not None
        self.assertEqual(core_u["role"], "core")
        self.assertIsNotNone(mentor_u)
        assert mentor_u is not None
        self.assertEqual(mentor_u["role"], "mentor")
        self.assertIsNotNone(linked_u)
        assert linked_u is not None
        self.assertTrue(linked_u["alsoMember"])
        self.assertNotIn("users/members/core-001.json", read_paths)
        self.assertNotIn("users/members/mentor-001.json", read_paths)
        self.assertIn("users/members/mentor-linked.json", read_paths)

    async def test_computed_leaderboard_cached_and_invalidated_on_write(self) -> None:
        await self.storage.write(
            "users/members/m1.json",
            {
                "id": "m1",
                "name": "Alice",
                "email": "a@x.com",
                "role": "member",
                "branch": "CSE",
                "academicYear": "1st Year",
                "status": "active",
            },
        )
        await self.storage.write("users/mentors.json", [])
        await self.storage.write("potds/history.json", [])
        await self.storage.write("settings/platform-settings.json", {})
        await self.storage.write(
            "profiles/m1.json",
            {
                "memberId": "m1",
                "leetcode": {"username": "a_lc", "totalSolved": 10, "contestRating": 1500},
            },
        )

        first = await self.lb.get_leaderboard("acm-overall")
        self.assertEqual(first["entries"][0]["leetcodeSolved"], 10)
        self.assertIn("acm:lb:ver", self.fake_tcp.store)

        # Clear L1 and spy on repo.get_members to confirm Redis L2 serves cached result
        self.lb._l1_cache.clear()
        orig_get_members = self.repo.get_members
        member_calls = 0

        async def counted_get_members():
            nonlocal member_calls
            member_calls += 1
            return await orig_get_members()

        self.repo.get_members = counted_get_members  # type: ignore[method-assign]
        second = await self.lb.get_leaderboard("acm-overall")
        self.assertEqual(second["entries"][0]["leetcodeSolved"], 10)
        self.assertEqual(member_calls, 0)

        # Updating a profile invalidates acm:lb:ver via storage._invalidation_keys
        await self.repo.save_cp_profile(
            {
                "memberId": "m1",
                "leetcode": {"username": "a_lc", "totalSolved": 99, "contestRating": 1900},
            },
        )
        self.assertNotIn("acm:lb:ver", self.fake_tcp.store)

        third = await self.lb.get_leaderboard("acm-overall")
        self.assertEqual(third["entries"][0]["leetcodeSolved"], 99)
        self.assertEqual(member_calls, 1)
