from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Dict
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from sqlalchemy import Boolean, DateTime, Engine, String, Text, create_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.pool import NullPool


class Base(DeclarativeBase):
    pass


class DocumentRecord(Base):
    """Stores club JSON/text documents in Supabase Postgres via SQLAlchemy."""

    __tablename__ = "app_documents"

    path: Mapped[str] = mapped_column(String(512), primary_key=True)
    collection: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    sha: Mapped[str] = mapped_column(String(64), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )


class AuthCredentialRow(Base):
    """Stores user authentication credentials & recovery/invite tokens."""

    __tablename__ = "auth_credentials"

    user_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    email: Mapped[str] = mapped_column(
        String(255), unique=True, index=True, nullable=False
    )
    password_hash: Mapped[str] = mapped_column(Text, nullable=False, default="")
    role: Mapped[str] = mapped_column(String(32), nullable=False)
    invite_token: Mapped[str] = mapped_column(
        String(128), index=True, nullable=True
    )
    invite_expires_at: Mapped[str] = mapped_column(String(64), nullable=True)
    reset_token: Mapped[str] = mapped_column(
        String(128), index=True, nullable=True
    )
    reset_expires_at: Mapped[str] = mapped_column(String(64), nullable=True)
    email_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    updated_at: Mapped[str] = mapped_column(String(64), nullable=False)


class RevokedTokenRow(Base):
    """Stores revoked JWT IDs (jti) across serverless invocations."""

    __tablename__ = "revoked_tokens"

    jti: Mapped[str] = mapped_column(String(128), primary_key=True)
    revoked_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )


_STRIP_QUERY_PARAMS = {"supa", "pgbouncer"}


def normalize_sqlalchemy_url(raw_url: str) -> str:
    if not raw_url:
        raise ValueError("Database URL is required")
    if raw_url.startswith("sqlite"):
        return raw_url

    parsed = urlparse(raw_url)
    scheme = parsed.scheme
    if scheme in ("postgres", "postgresql"):
        scheme = "postgresql+psycopg"

    kept_params = [
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=True)
        if k not in _STRIP_QUERY_PARAMS
    ]
    return urlunparse(parsed._replace(scheme=scheme, query=urlencode(kept_params)))


_ENGINE_CACHE: Dict[str, Engine] = {}


def create_db_engine(raw_url: str) -> Engine:
    url = normalize_sqlalchemy_url(raw_url)
    cached = _ENGINE_CACHE.get(url)
    if cached is not None:
        return cached

    kwargs: Dict[str, object] = {"pool_pre_ping": True}
    if url.startswith("postgresql+psycopg"):
        parsed = urlparse(raw_url)
        is_serverless = os.getenv("VERCEL") == "1"
        if is_serverless:
            kwargs["poolclass"] = NullPool
        else:
            kwargs["pool_size"] = 5
            kwargs["max_overflow"] = 5
        # PgBouncer transaction mode on port 6543 requires disabling prepared statements
        if parsed.port == 6543 or "pgbouncer=true" in parsed.query or "supa=" in parsed.query:
            kwargs["connect_args"] = {"prepare_threshold": None}
    elif url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}

    engine = create_engine(url, **kwargs)
    _ENGINE_CACHE[url] = engine
    return engine


def init_db(engine: Engine) -> None:
    Base.metadata.create_all(engine)
