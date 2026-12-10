from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Optional

from dotenv import load_dotenv

BACKEND_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(BACKEND_ROOT / ".env")


@dataclass
class GitHubConfig:
    token: str
    owner: str
    repo: str
    branch: str


@dataclass
class AppConfig:
    port: int
    node_env: str
    frontend_url: str
    jwt_secret: str
    storage_driver: Literal["local", "github"]
    data_dir: str
    auth_store_dir: str
    github: GitHubConfig
    enable_cron: bool
    allow_live_cp_fetch: bool


def load_config(overrides: Optional[dict] = None) -> AppConfig:
    raw_data_dir = os.getenv("DATA_DIR")
    default_data_dir = (BACKEND_ROOT.parent.parent.parent / "acm-codehub-data").resolve()
    data_dir = (
        str((BACKEND_ROOT / raw_data_dir).resolve())
        if raw_data_dir
        else str(default_data_dir)
    )

    is_vercel = os.getenv("VERCEL") == "1"
    raw_auth_dir = os.getenv("AUTH_STORE_DIR")
    if raw_auth_dir:
        auth_store_dir = str((BACKEND_ROOT / raw_auth_dir).resolve())
    elif is_vercel:
        auth_store_dir = "/tmp/acm-codehub-auth"
    else:
        auth_store_dir = str((BACKEND_ROOT / ".auth-store").resolve())

    default_cron = "false" if is_vercel else "true"
    cfg = AppConfig(
        port=int(os.getenv("PORT", "4000")),
        node_env=os.getenv("NODE_ENV", "development"),
        frontend_url=os.getenv("FRONTEND_URL", "http://localhost:5173"),
        jwt_secret=os.getenv(
            "JWT_SECRET", "dev-acm-codehub-secret-change-in-production"
        ),
        storage_driver="github" if os.getenv("STORAGE_DRIVER") == "github" else "local",
        data_dir=data_dir,
        auth_store_dir=auth_store_dir,
        github=GitHubConfig(
            token=os.getenv("GITHUB_TOKEN", ""),
            owner=os.getenv("GITHUB_OWNER", ""),
            repo=os.getenv("GITHUB_REPO", "acm-codehub-data"),
            branch=os.getenv("GITHUB_BRANCH", "main"),
        ),
        enable_cron=os.getenv("ENABLE_CRON", default_cron).lower() != "false",
        allow_live_cp_fetch=os.getenv("ALLOW_LIVE_CP_FETCH", "false").lower() == "true",
    )
    if overrides:
        for k, v in overrides.items():
            if hasattr(cfg, k):
                setattr(cfg, k, v)
    return cfg
