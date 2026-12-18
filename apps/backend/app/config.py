from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Optional

from dotenv import load_dotenv

BACKEND_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_ROOT.parent.parent

# Load root .env.local (e.g. from `vercel env pull`) and backend .env if present
load_dotenv(REPO_ROOT / ".env.local", override=False)
load_dotenv(BACKEND_ROOT / ".env", override=False)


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
    storage_driver: Literal["local", "github", "supabase"]
    data_dir: str
    auth_store_dir: str
    github: GitHubConfig
    enable_cron: bool
    allow_live_cp_fetch: bool
    database_url: str = ""
    upstash_redis_rest_url: str = ""
    upstash_redis_rest_token: str = ""
    redis_url: str = ""
    enable_cache: bool = True


DEFAULT_DEV_JWT_SECRET = "dev-acm-codehub-secret-change-in-production"


def _parse_bool_env(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() not in ("false", "0", "no", "off")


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

    database_url = (
        os.getenv("DATABASE_URL")
        or os.getenv("POSTGRES_URL")
        or os.getenv("POSTGRES_PRISMA_URL")
        or os.getenv("POSTGRES_URL_NON_POOLING")
        or ""
    )

    raw_driver = (os.getenv("STORAGE_DRIVER") or "").strip().lower()
    if raw_driver == "github":
        storage_driver: Literal["local", "github", "supabase"] = "github"
    elif raw_driver in ("supabase", "postgres", "postgresql"):
        storage_driver = "supabase"
    elif raw_driver == "local":
        storage_driver = "local"
    else:
        storage_driver = "supabase" if database_url else "local"

    prod_url = os.getenv("VERCEL_PROJECT_PRODUCTION_URL")
    default_frontend = f"https://{prod_url}" if prod_url else "http://localhost:5173"
    node_env = os.getenv("NODE_ENV", "production" if is_vercel else "development").strip()
    is_prod = is_vercel or node_env.lower() == "production"
    raw_jwt_secret = (os.getenv("JWT_SECRET") or "").strip()
    if is_prod and (not raw_jwt_secret or raw_jwt_secret == DEFAULT_DEV_JWT_SECRET):
        raise RuntimeError(
            "JWT_SECRET must be set to a strong non-default secret in production"
        )
    jwt_secret = raw_jwt_secret or DEFAULT_DEV_JWT_SECRET

    raw_port = (os.getenv("PORT") or "4000").strip()
    cfg = AppConfig(
        port=int(raw_port) if raw_port.isdigit() else 4000,
        node_env=node_env,
        frontend_url=os.getenv("FRONTEND_URL", default_frontend).strip().rstrip("/"),
        jwt_secret=jwt_secret,
        storage_driver=storage_driver,
        data_dir=data_dir,
        auth_store_dir=auth_store_dir,
        database_url=database_url,
        github=GitHubConfig(
            token=os.getenv("GITHUB_TOKEN", ""),
            owner=os.getenv("GITHUB_OWNER", ""),
            repo=os.getenv("GITHUB_REPO", "acm-codehub-data"),
            branch=os.getenv("GITHUB_BRANCH", "main"),
        ),
        enable_cron=_parse_bool_env("ENABLE_CRON", not is_vercel),
        # On unless explicitly disabled: with it off, a sync cannot load any
        # LeetCode/Codeforces/CodeChef data and newly linked profiles stay empty.
        allow_live_cp_fetch=_parse_bool_env("ALLOW_LIVE_CP_FETCH", True),
        upstash_redis_rest_url=(
            os.getenv("UPSTASH_REDIS_REST_URL")
            or os.getenv("KV_REST_API_URL")
            or ""
        ).strip(),
        upstash_redis_rest_token=(
            os.getenv("UPSTASH_REDIS_REST_TOKEN")
            or os.getenv("KV_REST_API_TOKEN")
            or ""
        ).strip(),
        redis_url=(
            os.getenv("REDIS_URL")
            or os.getenv("REDIS_CLOUD_URL")
            or ""
        ).strip(),
        enable_cache=_parse_bool_env("ENABLE_CACHE", True),
    )
    if overrides:
        for k, v in overrides.items():
            if hasattr(cfg, k):
                setattr(cfg, k, v)
    return cfg
