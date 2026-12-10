from __future__ import annotations

import base64
import json
from typing import Any, Callable, Dict, List, Optional
from urllib.parse import quote

import httpx

from .base import (
    ConflictError,
    MemoryCache,
    NotFoundError,
    StorageReadResult,
    StorageService,
    WriteQueue,
    normalize_storage_path,
    serialize_storage_payload,
)


class GitHubStorageService(StorageService):
    """GitHub Contents API backed StorageService with SHA concurrency & TTL cache."""

    def __init__(
        self,
        token: str,
        owner: str,
        repo: str,
        branch: str = "main",
        cache_ttl_ms: int = 30_000,
    ) -> None:
        if not token or not owner or not repo:
            raise ValueError("GitHubStorageService requires token, owner, and repo")
        self.token = token
        self.owner = owner
        self.repo = repo
        self.branch = branch or "main"
        self.write_queue = WriteQueue()
        self.cache = MemoryCache(cache_ttl_ms)

    def _api_url(self, file_path: str) -> str:
        encoded = "/".join(quote(seg, safe="") for seg in file_path.split("/"))
        return (
            f"https://api.github.com/repos/{quote(self.owner, safe='')}/"
            f"{quote(self.repo, safe='')}/contents/{encoded}"
        )

    def _headers(self) -> Dict[str, str]:
        return {
            "Authorization": f"Bearer {self.token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "Content-Type": "application/json",
            "User-Agent": "acm-codehub-backend",
        }

    async def _read_raw(self, file_path: str) -> Optional[StorageReadResult[str]]:
        normalized = normalize_storage_path(file_path)
        cached = self.cache.get(f"file:{normalized}")
        if cached is not None:
            return cached

        url = f"{self._api_url(normalized)}?ref={quote(self.branch, safe='')}"
        async with httpx.AsyncClient(timeout=12.0) as client:
            res = await client.get(url, headers=self._headers())

        if res.status_code == 404:
            return None
        if res.status_code >= 400:
            raise RuntimeError(
                f"GitHub read failed ({res.status_code}) for {normalized}: {res.text}"
            )

        payload = res.json()
        if payload.get("type") != "file" or "content" not in payload:
            return None
        decoded = base64.b64decode(payload["content"]).decode("utf-8")
        result = StorageReadResult(data=decoded, sha=payload["sha"])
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
            content = serialize_storage_payload(data)
            body: Dict[str, str] = {
                "message": commit_message or f"chore(data): update {normalized}",
                "content": base64.b64encode(content.encode("utf-8")).decode("ascii"),
                "branch": self.branch,
            }
            if expected_sha:
                body["sha"] = expected_sha

            async with httpx.AsyncClient(timeout=15.0) as client:
                res = await client.put(
                    self._api_url(normalized), headers=self._headers(), json=body
                )

            if res.status_code in (409, 422):
                raise ConflictError(f"GitHub SHA conflict on {normalized}: {res.text}")
            if res.status_code >= 400:
                raise RuntimeError(
                    f"GitHub write failed ({res.status_code}) for {normalized}: {res.text}"
                )

            sha = res.json()["content"]["sha"]
            self.cache.invalidate(f"file:{normalized}")
            self.cache.invalidate_prefix("list:")
            return sha

        return await self.write_queue.enqueue(normalized, _task)

    async def delete(
        self,
        file_path: str,
        expected_sha: str,
        commit_message: Optional[str] = None,
    ) -> None:
        normalized = normalize_storage_path(file_path)

        async def _task() -> None:
            async with httpx.AsyncClient(timeout=15.0) as client:
                res = await client.request(
                    "DELETE",
                    self._api_url(normalized),
                    headers=self._headers(),
                    json={
                        "message": commit_message
                        or f"chore(data): delete {normalized}",
                        "sha": expected_sha,
                        "branch": self.branch,
                    },
                )

            if res.status_code == 404:
                raise NotFoundError(f"GitHub file not found: {normalized}")
            if res.status_code in (409, 422):
                raise ConflictError(
                    f"GitHub SHA conflict deleting {normalized}: {res.text}"
                )
            if res.status_code >= 400:
                raise RuntimeError(
                    f"GitHub delete failed ({res.status_code}) for {normalized}: {res.text}"
                )

            self.cache.invalidate(f"file:{normalized}")
            self.cache.invalidate_prefix("list:")

        await self.write_queue.enqueue(normalized, _task)

    async def list(self, dir_path: str) -> List[str]:
        normalized = normalize_storage_path(dir_path) if dir_path else ""
        cache_key = f"list:{normalized}"
        cached = self.cache.get(cache_key)
        if cached is not None:
            return list(cached)

        url = f"{self._api_url(normalized)}?ref={quote(self.branch, safe='')}"
        async with httpx.AsyncClient(timeout=12.0) as client:
            res = await client.get(url, headers=self._headers())

        if res.status_code == 404:
            return []
        if res.status_code >= 400:
            raise RuntimeError(
                f"GitHub list failed ({res.status_code}) for {normalized}: {res.text}"
            )

        items = res.json()
        files: List[str] = []
        for item in items:
            if item.get("type") == "file":
                files.append(item["path"])
            elif item.get("type") == "dir":
                files.extend(await self.list(item["path"]))

        files.sort()
        self.cache.set(cache_key, files)
        return files

    async def exists(self, file_path: str) -> bool:
        return (await self._read_raw(file_path)) is not None
