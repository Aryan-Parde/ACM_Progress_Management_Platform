from __future__ import annotations

import asyncio
import hashlib
import json
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any, Callable, Dict, Generic, List, Optional, Tuple, TypeVar

T = TypeVar("T")


class ConflictError(Exception):
    status_code = 409


class NotFoundError(Exception):
    status_code = 404


@dataclass
class StorageReadResult(Generic[T]):
    data: T
    sha: str


def compute_blob_sha(content: Any) -> str:
    """Computes a Git-compatible blob SHA-1 hash for deterministic concurrency."""
    buf = content.encode("utf-8") if isinstance(content, str) else content
    header = f"blob {len(buf)}\0".encode("utf-8")
    return hashlib.sha1(header + buf).hexdigest()


def normalize_storage_path(input_path: str) -> str:
    cleaned = input_path.replace("\\", "/").strip("/")
    if not cleaned or any(seg in ("..", ".") for seg in cleaned.split("/")):
        raise ValueError(f"Invalid storage path: {input_path}")
    return cleaned


def serialize_storage_payload(data: Any) -> str:
    if isinstance(data, str):
        return data
    return json.dumps(data, indent=2, ensure_ascii=False) + "\n"


class MemoryCache:
    def __init__(self, ttl_ms: int = 30_000) -> None:
        self._store: Dict[str, Tuple[Any, float]] = {}
        self._ttl_sec = ttl_ms / 1000.0

    def get(self, key: str) -> Any:
        if self._ttl_sec <= 0:
            return None
        entry = self._store.get(key)
        if not entry:
            return None
        val, expires_at = entry
        if time.monotonic() > expires_at:
            self._store.pop(key, None)
            return None
        return val

    def set(self, key: str, value: Any, ttl_ms: Optional[int] = None) -> None:
        ttl = (ttl_ms / 1000.0) if ttl_ms is not None else self._ttl_sec
        if ttl <= 0:
            return
        self._store[key] = (value, time.monotonic() + ttl)

    def invalidate(self, key: str) -> None:
        self._store.pop(key, None)

    def invalidate_prefix(self, prefix: str) -> None:
        for k in [k for k in self._store.keys() if k.startswith(prefix)]:
            self._store.pop(k, None)

    def clear(self) -> None:
        self._store.clear()


class WriteQueue:
    """Serializes mutations targeting the same file path per running event loop."""

    def __init__(self) -> None:
        self._locks: Dict[Tuple[int, str], asyncio.Lock] = {}

    async def enqueue(self, key: str, task: Callable[[], Any]) -> Any:
        loop_id = id(asyncio.get_running_loop())
        lock_key = (loop_id, key)
        lock = self._locks.get(lock_key)
        if lock is None:
            lock = asyncio.Lock()
            self._locks[lock_key] = lock
        async with lock:
            return await task()


class StorageService(ABC):
    @abstractmethod
    async def read(self, file_path: str) -> Optional[StorageReadResult[Any]]:
        raise NotImplementedError

    @abstractmethod
    async def read_json(self, file_path: str) -> Optional[StorageReadResult[Any]]:
        raise NotImplementedError

    @abstractmethod
    async def read_text(self, file_path: str) -> Optional[StorageReadResult[str]]:
        raise NotImplementedError

    @abstractmethod
    async def write(
        self,
        file_path: str,
        data: Any,
        expected_sha: Optional[str] = None,
        commit_message: Optional[str] = None,
    ) -> str:
        raise NotImplementedError

    @abstractmethod
    async def delete(
        self,
        file_path: str,
        expected_sha: str,
        commit_message: Optional[str] = None,
    ) -> None:
        raise NotImplementedError

    @abstractmethod
    async def list(self, dir_path: str) -> List[str]:
        raise NotImplementedError

    @abstractmethod
    async def exists(self, file_path: str) -> bool:
        raise NotImplementedError

    async def read_prefix_json(
        self, dir_path: str
    ) -> List[Tuple[str, Any]]:
        """Read all JSON files under dir_path as sorted (path, parsed_data) pairs."""
        files = [f for f in await self.list(dir_path) if f.endswith(".json")]
        results = await asyncio.gather(*(self.read_json(f) for f in files))
        return [
            (f, res.data)
            for f, res in zip(files, results)
            if res is not None
        ]

    async def update_json(
        self,
        file_path: str,
        updater: Callable[[Any], Any],
        commit_message: Optional[str] = None,
        max_retries: int = 15,
    ) -> Dict[str, Any]:
        last_err: Optional[Exception] = None
        for attempt in range(max_retries):
            existing = await self.read_json(file_path)
            next_data = updater(existing.data if existing else None)
            try:
                sha = await self.write(
                    file_path,
                    next_data,
                    existing.sha if existing else None,
                    commit_message,
                )
                return {"data": next_data, "sha": sha}
            except ConflictError as err:
                if attempt < max_retries - 1:
                    if hasattr(self, "cache"):
                        self.cache.invalidate(
                            f"file:{normalize_storage_path(file_path)}"
                        )
                    last_err = err
                    continue
                raise
        assert last_err is not None
        raise last_err
