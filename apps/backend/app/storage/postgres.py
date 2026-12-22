from __future__ import annotations

import asyncio
import base64
import json
import zlib
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import Engine, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import DocumentRecord, init_db
from .base import (
    ConflictError,
    MemoryCache,
    NotFoundError,
    StorageReadResult,
    StorageService,
    WriteQueue,
    compute_blob_sha,
    normalize_storage_path,
    serialize_storage_payload,
)


class SqlAlchemyStorageService(StorageService):
    """PostgreSQL / SQLAlchemy-backed StorageService compatible with Supabase."""

    def __init__(
        self,
        engine: Engine,
        cache_ttl_ms: int = 30_000,
        create_tables: bool = True,
        redis_client: Optional[Any] = None,
        redis_ttl_seconds: int = 300,
        enable_cache: bool = True,
    ) -> None:
        self.engine = engine
        self.write_queue = WriteQueue()
        self.cache = MemoryCache(cache_ttl_ms if enable_cache else 0)
        self.redis = redis_client
        self.redis_ttl_seconds = redis_ttl_seconds
        self.enable_cache = enable_cache
        self._dialect = engine.dialect.name
        if create_tables:
            init_db(self.engine)

    @property
    def _redis_cache_active(self) -> bool:
        return bool(self.enable_cache and self.redis and self.redis.enabled)

    def _invalidation_keys(self, normalized: str) -> List[str]:
        if not self.redis or not self.redis.enabled:
            return []
        keys = [
            self.redis.key("doc", normalized),
            self.redis.key("list"),
            self.redis.key("prefix"),
        ]
        parts = normalized.split("/")[:-1]
        for idx in range(1, len(parts) + 1):
            prefix_dir = "/".join(parts[:idx])
            keys.append(self.redis.key("list", prefix_dir))
            keys.append(self.redis.key("prefix", prefix_dir))
        if normalized.startswith(
            (
                "users/",
                "profiles/",
                "submissions/",
                "potds/",
                "config/",
                "settings/",
                "statistics/snapshots/",
            )
        ):
            keys.append(self.redis.key("lb", "ver"))
        return keys

    def _read_raw_sync(self, normalized: str) -> Optional[StorageReadResult[str]]:
        with Session(self.engine) as session:
            row = session.get(DocumentRecord, normalized)
            if row is None:
                return None
            return StorageReadResult(data=row.content, sha=row.sha)

    async def _read_raw(self, file_path: str) -> Optional[StorageReadResult[str]]:
        normalized = normalize_storage_path(file_path)
        cached = self.cache.get(f"file:{normalized}")
        if cached is not None:
            return cached

        if self._redis_cache_active:
            l2 = await self.redis.get_json(self.redis.key("doc", normalized))
            if isinstance(l2, dict) and "data" in l2 and "sha" in l2:
                res = StorageReadResult(data=l2["data"], sha=l2["sha"])
                self.cache.set(f"file:{normalized}", res)
                return res

        result = await asyncio.to_thread(self._read_raw_sync, normalized)
        if result is not None:
            self.cache.set(f"file:{normalized}", result)
            if self._redis_cache_active:
                await self.redis.set_json(
                    self.redis.key("doc", normalized),
                    {"data": result.data, "sha": result.sha},
                    ttl_seconds=self.redis_ttl_seconds,
                )
        return result

    async def read(self, file_path: str) -> Optional[StorageReadResult[Any]]:
        raw = await self._read_raw(file_path)
        if raw is None:
            return None
        if file_path.endswith(".json"):
            return StorageReadResult(data=json.loads(raw.data), sha=raw.sha)
        return raw

    async def read_json(self, file_path: str) -> Optional[StorageReadResult[Any]]:
        raw = await self._read_raw(file_path)
        if raw is None:
            return None
        return StorageReadResult(data=json.loads(raw.data), sha=raw.sha)

    async def read_text(self, file_path: str) -> Optional[StorageReadResult[str]]:
        return await self._read_raw(file_path)

    def _write_sync(
        self, normalized: str, serialized: str, new_sha: str, expected_sha: Optional[str]
    ) -> str:
        collection = normalized.split("/", 1)[0]
        now = datetime.now(timezone.utc)
        try:
            with Session(self.engine) as session:
                with session.begin():
                    stmt = select(DocumentRecord).where(DocumentRecord.path == normalized)
                    if self._dialect == "postgresql":
                        stmt = stmt.with_for_update()
                    existing = session.execute(stmt).scalar_one_or_none()
                    current_sha = existing.sha if existing is not None else None

                    if expected_sha is not None:
                        if current_sha is None:
                            raise NotFoundError(
                                f"Cannot update missing file {normalized} with expectedSha={expected_sha}"
                            )
                        if current_sha != expected_sha:
                            raise ConflictError(
                                f"SHA conflict writing {normalized}: expected {expected_sha}, actual {current_sha}"
                            )
                    elif current_sha is not None:
                        raise ConflictError(
                            f"File {normalized} already exists; provide expectedSha to update"
                        )

                    if existing is None:
                        session.add(
                            DocumentRecord(
                                path=normalized,
                                collection=collection,
                                content=serialized,
                                sha=new_sha,
                                updated_at=now,
                            )
                        )
                    else:
                        existing.collection = collection
                        existing.content = serialized
                        existing.sha = new_sha
                        existing.updated_at = now
        except IntegrityError as exc:
            raise ConflictError(
                f"Concurrent write conflict for {normalized}; retry with latest SHA"
            ) from exc

        return new_sha

    async def write(
        self,
        file_path: str,
        data: Any,
        expected_sha: Optional[str] = None,
        commit_message: Optional[str] = None,
    ) -> str:
        normalized = normalize_storage_path(file_path)
        serialized = serialize_storage_payload(data)
        new_sha = compute_blob_sha(serialized)

        async def _task() -> str:
            sha = await asyncio.to_thread(
                self._write_sync, normalized, serialized, new_sha, expected_sha
            )
            self.cache.invalidate(f"file:{normalized}")
            self.cache.invalidate_prefix("list:")
            if self.redis and self.redis.enabled:
                await self.redis.unlink(self._invalidation_keys(normalized))
            return sha

        return await self.write_queue.enqueue(normalized, _task)

    def _delete_sync(self, normalized: str, expected_sha: str) -> None:
        with Session(self.engine) as session:
            with session.begin():
                stmt = select(DocumentRecord).where(DocumentRecord.path == normalized)
                if self._dialect == "postgresql":
                    stmt = stmt.with_for_update()
                existing = session.execute(stmt).scalar_one_or_none()
                if existing is None:
                    raise NotFoundError(f"File not found: {normalized}")
                if existing.sha != expected_sha:
                    raise ConflictError(
                        f"SHA conflict deleting {normalized}: expected {expected_sha}, actual {existing.sha}"
                    )
                session.delete(existing)

    async def delete(
        self,
        file_path: str,
        expected_sha: str,
        commit_message: Optional[str] = None,
    ) -> None:
        normalized = normalize_storage_path(file_path)

        async def _task() -> None:
            await asyncio.to_thread(self._delete_sync, normalized, expected_sha)
            self.cache.invalidate(f"file:{normalized}")
            self.cache.invalidate_prefix("list:")
            if self.redis and self.redis.enabled:
                await self.redis.unlink(self._invalidation_keys(normalized))

        await self.write_queue.enqueue(normalized, _task)

    def _list_sync(self, normalized: str) -> List[str]:
        with Session(self.engine) as session:
            stmt = select(DocumentRecord.path)
            if normalized:
                stmt = stmt.where(
                    DocumentRecord.path.startswith(f"{normalized}/", autoescape=True)
                )
            stmt = stmt.order_by(DocumentRecord.path.asc())
            return list(session.execute(stmt).scalars().all())

    async def list(self, dir_path: str) -> List[str]:
        normalized = normalize_storage_path(dir_path) if dir_path else ""
        cache_key = f"list:{normalized}"
        cached = self.cache.get(cache_key)
        if cached is not None:
            return list(cached)

        if self._redis_cache_active:
            l2 = await self.redis.get_json(self.redis.key("list", normalized))
            if isinstance(l2, list):
                self.cache.set(cache_key, l2)
                return list(l2)

        files = await asyncio.to_thread(self._list_sync, normalized)
        self.cache.set(cache_key, files)
        if self._redis_cache_active:
            await self.redis.set_json(
                self.redis.key("list", normalized),
                files,
                ttl_seconds=self.redis_ttl_seconds,
            )
        return files

    def _read_prefix_sync(self, normalized: str) -> List[tuple]:
        with Session(self.engine) as session:
            stmt = select(
                DocumentRecord.path, DocumentRecord.content, DocumentRecord.sha
            )
            if normalized:
                stmt = stmt.where(
                    DocumentRecord.path.startswith(f"{normalized}/", autoescape=True)
                )
            stmt = stmt.order_by(DocumentRecord.path.asc())
            return list(session.execute(stmt).all())

    async def read_prefix_json(self, dir_path: str) -> List[tuple]:
        normalized = normalize_storage_path(dir_path) if dir_path else ""
        rows: Optional[List[Any]] = None
        from_redis = False
        prefix_key = self.redis.key("prefix", normalized) if self._redis_cache_active else None
        if prefix_key:
            raw_l2 = await self.redis.get(prefix_key)
            if isinstance(raw_l2, str) and raw_l2.startswith("z:"):
                try:
                    decoded = zlib.decompress(base64.b64decode(raw_l2[2:])).decode("utf-8")
                    parsed = json.loads(decoded)
                    if isinstance(parsed, list):
                        rows = parsed
                        from_redis = True
                except Exception:
                    rows = None

        if rows is None:
            rows = await asyncio.to_thread(self._read_prefix_sync, normalized)

        out = []
        file_paths = []
        bundle: List[List[str]] = []
        for path, content, sha in rows:
            file_paths.append(path)
            bundle.append([path, content, sha])
            self.cache.set(f"file:{path}", StorageReadResult(data=content, sha=sha))
            if path.endswith(".json"):
                out.append((path, json.loads(content)))
        self.cache.set(f"list:{normalized}", file_paths)
        if not from_redis and prefix_key:
            try:
                raw_json = json.dumps(bundle, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
                compressed = "z:" + base64.b64encode(zlib.compress(raw_json, level=6)).decode("ascii")
                if len(compressed) <= 512_000:
                    await self.redis.set(prefix_key, compressed, ex=self.redis_ttl_seconds)
            except Exception:
                pass
        return out

    def _exists_sync(self, normalized: str) -> bool:
        with Session(self.engine) as session:
            stmt = select(DocumentRecord.path).where(DocumentRecord.path == normalized)
            return session.execute(stmt).scalar_one_or_none() is not None

    async def exists(self, file_path: str) -> bool:
        normalized = normalize_storage_path(file_path)
        if self.cache.get(f"file:{normalized}") is not None:
            return True
        return await asyncio.to_thread(self._exists_sync, normalized)
