from __future__ import annotations

from typing import Any, Optional

from ..config import AppConfig
from ..db import create_db_engine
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
from .postgres import SqlAlchemyStorageService


def create_storage_service(
    config: AppConfig, redis_client: Optional[Any] = None
) -> StorageService:
    if config.storage_driver == "supabase":
        engine = create_db_engine(config.database_url)
        return SqlAlchemyStorageService(engine, redis_client=redis_client)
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
    "SqlAlchemyStorageService",
    "create_storage_service",
    "compute_blob_sha",
    "normalize_storage_path",
    "serialize_storage_payload",
]
