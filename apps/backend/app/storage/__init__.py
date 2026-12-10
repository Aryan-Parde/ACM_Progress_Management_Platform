from __future__ import annotations

from ..config import AppConfig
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
from .github import GitHubStorageService
from .local import LocalFileStorageService


def create_storage_service(config: AppConfig) -> StorageService:
    if config.storage_driver == "github":
        return GitHubStorageService(
            token=config.github.token,
            owner=config.github.owner,
            repo=config.github.repo,
            branch=config.github.branch,
        )
    return LocalFileStorageService(config.data_dir)


__all__ = [
    "ConflictError",
    "NotFoundError",
    "MemoryCache",
    "WriteQueue",
    "StorageReadResult",
    "StorageService",
    "LocalFileStorageService",
    "GitHubStorageService",
    "create_storage_service",
    "compute_blob_sha",
    "normalize_storage_path",
    "serialize_storage_payload",
]
