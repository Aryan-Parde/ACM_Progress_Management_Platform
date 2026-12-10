from __future__ import annotations

import asyncio
import json
import random
import time
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

import httpx


def _jittered_ttl(ttl_seconds: int) -> int:
    """Apply +/-5-10% TTL jitter (minimum 1s) to avoid synchronized expiry."""
    if ttl_seconds <= 1:
        return max(1, ttl_seconds)
    factor = 1.0 + random.uniform(-0.05, 0.10)
    return max(1, int(round(ttl_seconds * factor)))


class UpstashRedisClient:
    """Lightweight async Upstash Redis REST client built on httpx.

    Uses Upstash's stateless HTTPS REST API, which avoids TCP connection-pool
    exhaustion on serverless runtimes like Vercel Functions and fails open on
    transient errors when used as a cache or rate-limit store.
    """

    def __init__(
        self,
        rest_url: str,
        rest_token: str,
        *,
        key_prefix: str = "acm",
        timeout_seconds: float = 2.5,
        transport: Optional[httpx.AsyncBaseTransport] = None,
    ) -> None:
        self.rest_url = (rest_url or "").strip().rstrip("/")
        self.rest_token = (rest_token or "").strip()
        self.key_prefix = (key_prefix or "acm").strip(":")
        self.timeout_seconds = timeout_seconds
        self._transport = transport
        self._clients_by_loop: Dict[int, httpx.AsyncClient] = {}

    @property
    def enabled(self) -> bool:
        return bool(self.rest_url and self.rest_token)

    def key(self, *parts: str) -> str:
        cleaned = [str(p).strip(":") for p in parts if str(p) != ""]
        if self.key_prefix:
            return ":".join([self.key_prefix, *cleaned])
        return ":".join(cleaned)

    def _get_client(self) -> httpx.AsyncClient:
        loop_id = id(asyncio.get_running_loop())
        client = self._clients_by_loop.get(loop_id)
        if client is None or client.is_closed:
            kwargs: Dict[str, Any] = {
                "timeout": self.timeout_seconds,
                "headers": {"Authorization": f"Bearer {self.rest_token}"},
            }
            if self._transport is not None:
                kwargs["transport"] = self._transport
            client = httpx.AsyncClient(**kwargs)
            self._clients_by_loop[loop_id] = client
        return client

    async def aclose(self) -> None:
        clients = list(self._clients_by_loop.values())
        self._clients_by_loop.clear()
        for client in clients:
            if not client.is_closed:
                await client.aclose()

    async def command(self, *args: Any) -> Any:
        if not self.enabled:
            return None
        client = self._get_client()
        resp = await client.post(self.rest_url, json=list(args))
        resp.raise_for_status()
        payload = resp.json()
        if isinstance(payload, dict) and payload.get("error"):
            raise RuntimeError(str(payload["error"]))
        return payload.get("result") if isinstance(payload, dict) else payload

    async def pipeline(self, commands: Sequence[Sequence[Any]]) -> List[Any]:
        if not self.enabled or not commands:
            return []
        client = self._get_client()
        resp = await client.post(f"{self.rest_url}/pipeline", json=[list(c) for c in commands])
        resp.raise_for_status()
        payload = resp.json()
        if not isinstance(payload, list):
            raise RuntimeError("Unexpected Upstash pipeline response")
        results: List[Any] = []
        for item in payload:
            if isinstance(item, dict):
                if item.get("error"):
                    raise RuntimeError(str(item["error"]))
                results.append(item.get("result"))
            else:
                results.append(item)
        return results

    async def ping(self) -> bool:
        if not self.enabled:
            return False
        try:
            return await self.command("PING") == "PONG"
        except Exception:
            return False

    async def get(self, key: str) -> Optional[str]:
        if not self.enabled:
            return None
        try:
            val = await self.command("GET", key)
            return None if val is None else str(val)
        except Exception:
            return None

    async def set(self, key: str, value: str, ex: Optional[int] = None) -> bool:
        if not self.enabled:
            return False
        try:
            if ex is not None:
                res = await self.command("SET", key, value, "EX", max(1, int(ex)))
            else:
                res = await self.command("SET", key, value)
            return res == "OK"
        except Exception:
            return False

    async def get_json(self, key: str) -> Any:
        raw = await self.get(key)
        if raw is None:
            return None
        try:
            return json.loads(raw)
        except Exception:
            return None

    async def set_json(
        self,
        key: str,
        value: Any,
        ttl_seconds: int = 30,
        *,
        jitter: bool = True,
        max_bytes: int = 512_000,
    ) -> bool:
        if not self.enabled:
            return False
        try:
            encoded = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
        except Exception:
            return False
        if len(encoded.encode("utf-8")) > max_bytes:
            return False
        ttl = _jittered_ttl(ttl_seconds) if jitter else max(1, int(ttl_seconds))
        return await self.set(key, encoded, ex=ttl)

    async def unlink(self, keys: Iterable[str]) -> int:
        unique_keys = [k for k in dict.fromkeys(keys) if k]
        if not self.enabled or not unique_keys:
            return 0
        try:
            res = await self.command("UNLINK", *unique_keys)
            return int(res or 0)
        except Exception:
            return 0

    async def check_rate_limit(
        self,
        identifier: str,
        limit: int = 300,
        window_seconds: int = 60,
    ) -> Tuple[bool, int, int]:
        """Fixed-window counter via single-round-trip Upstash pipeline.

        Returns (allowed, remaining, reset_in_seconds). Fails open if Redis is
        unavailable or disabled.
        """
        now = time.time()
        bucket = int(now // window_seconds)
        reset_in = max(1, int(window_seconds - (now % window_seconds)))
        if not self.enabled:
            return True, limit, reset_in

        rl_key = self.key("rl", identifier, str(bucket))
        try:
            results = await self.pipeline(
                [
                    ["INCR", rl_key],
                    ["EXPIRE", rl_key, window_seconds * 2],
                ]
            )
            count = int(results[0] or 0)
            allowed = count <= limit
            remaining = max(0, limit - count)
            return allowed, remaining, reset_in
        except Exception:
            return True, limit, reset_in
