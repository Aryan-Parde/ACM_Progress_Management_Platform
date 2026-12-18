from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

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


class LocalFileStorageService(StorageService):
    def __init__(self, root_dir: str, cache_ttl_ms: int = 15_000) -> None:
        self.root_dir = Path(root_dir).resolve()
        self.write_queue = WriteQueue()
        self.cache = MemoryCache(cache_ttl_ms)

    def _resolve_absolute(self, rel_path: str) -> Path:
        normalized = normalize_storage_path(rel_path)
        abs_path = (self.root_dir / normalized).resolve()
        if abs_path != self.root_dir and self.root_dir not in abs_path.parents:
            raise ValueError(f"Path escapes storage root: {rel_path}")
        return abs_path

    async def _read_raw(self, file_path: str) -> Optional[StorageReadResult[str]]:
        normalized = normalize_storage_path(file_path)
        cached = self.cache.get(f"file:{normalized}")
        if cached is not None:
            return cached

        abs_path = self._resolve_absolute(normalized)
        try:
            content = abs_path.read_text(encoding="utf-8")
        except FileNotFoundError:
            return None

        result = StorageReadResult(data=content, sha=compute_blob_sha(content))
        self.cache.set(f"file:{normalized}", result)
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

    async def write(
        self,
        file_path: str,
        data: Any,
        expected_sha: Optional[str] = None,
        commit_message: Optional[str] = None,
    ) -> str:
        normalized = normalize_storage_path(file_path)

        async def _task() -> str:
            abs_path = self._resolve_absolute(normalized)
            current_sha: Optional[str] = None
            if abs_path.exists():
                current_sha = compute_blob_sha(abs_path.read_text(encoding="utf-8"))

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

            serialized = serialize_storage_payload(data)
            new_sha = compute_blob_sha(serialized)

            abs_path.parent.mkdir(parents=True, exist_ok=True)
            tmp_path = abs_path.with_name(f"{abs_path.name}.{uuid.uuid4().hex}.tmp")
            tmp_path.write_text(serialized, encoding="utf-8")
            tmp_path.replace(abs_path)

            self.cache.invalidate(f"file:{normalized}")
            self.cache.invalidate_prefix("list:")
            return new_sha

        return await self.write_queue.enqueue(normalized, _task)

    async def delete(
        self,
        file_path: str,
        expected_sha: str,
        commit_message: Optional[str] = None,
    ) -> None:
        normalized = normalize_storage_path(file_path)

        async def _task() -> None:
            abs_path = self._resolve_absolute(normalized)
            try:
                existing = abs_path.read_text(encoding="utf-8")
            except FileNotFoundError as exc:
                raise NotFoundError(f"File not found: {normalized}") from exc

            current_sha = compute_blob_sha(existing)
            if current_sha != expected_sha:
                raise ConflictError(
                    f"SHA conflict deleting {normalized}: expected {expected_sha}, actual {current_sha}"
                )

            abs_path.unlink()
            self.cache.invalidate(f"file:{normalized}")
            self.cache.invalidate_prefix("list:")

        await self.write_queue.enqueue(normalized, _task)

    async def list(self, dir_path: str) -> List[str]:
        normalized = normalize_storage_path(dir_path) if dir_path else ""
        cache_key = f"list:{normalized}"
        cached = self.cache.get(cache_key)
        if cached is not None:
            return list(cached)

        abs_path = self._resolve_absolute(normalized) if normalized else self.root_dir
        if not abs_path.exists():
            return []

        files: List[str] = []
        for entry in abs_path.iterdir():
            if entry.name.startswith(".") or entry.is_symlink():
                continue
            rel = f"{normalized}/{entry.name}" if normalized else entry.name
            if entry.is_dir():
                files.extend(await self.list(rel))
            elif entry.is_file():
                files.append(rel)

        files.sort()
        self.cache.set(cache_key, files)
        return files

    async def exists(self, file_path: str) -> bool:
        normalized = normalize_storage_path(file_path)
        return self._resolve_absolute(normalized).exists()
