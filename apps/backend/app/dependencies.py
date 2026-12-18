from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable, Dict, Optional

from fastapi import Depends, HTTPException, Request

from .config import AppConfig
from .services import (
    AuditService,
    BaseAuthStore,
    BaseRedisClient,
    ContestCalendarService,
    DataRepository,
    LeaderboardService,
    PotdAutoDetectService,
    SyncService,
)
from .storage import StorageService


@dataclass
class AuthContext:
    user_id: str
    role: str
    email: str
    jti: str
    user: Dict[str, Any]


@dataclass
class AppState:
    config: AppConfig
    storage: StorageService
    auth_store: BaseAuthStore
    repo: DataRepository
    audit: AuditService
    leaderboard_service: LeaderboardService
    sync_service: SyncService
    auto_detect: PotdAutoDetectService
    contest_calendar: ContestCalendarService
    redis_client: Optional[BaseRedisClient] = None
    last_manual_sync_ms: Dict[str, float] = field(default_factory=dict)
    last_auto_detect_ms: Dict[str, float] = field(default_factory=dict)


def get_state(request: Request) -> AppState:
    return request.app.state.container


async def get_current_auth(
    request: Request, state: AppState = Depends(get_state)
) -> AuthContext:
    header = request.headers.get("authorization") or ""
    token = header[len("Bearer ") :].strip() if header.startswith("Bearer ") else ""
    if not token:
        raise HTTPException(status_code=401, detail="Authentication required")

    payload = await state.auth_store.verify_token(token)
    if not payload:
        raise HTTPException(status_code=401, detail="Invalid or expired session token")

    user = await state.repo.get_user_by_id(payload["sub"])
    if not user or user.get("status") == "inactive":
        raise HTTPException(
            status_code=403, detail="Account is inactive or unavailable"
        )

    token_valid_after = user.get("tokenValidAfter")
    if token_valid_after is not None and float(payload.get("iat", 0)) < float(
        token_valid_after
    ):
        raise HTTPException(
            status_code=401, detail="Session invalidated; please log in again"
        )

    return AuthContext(
        user_id=user["id"],
        role=user["role"],
        email=user.get("email") or "",
        jti=payload["jti"],
        user=user,
    )


MAIN_ADMIN_EMAIL = "core@acm.college.edu"


def is_main_admin(user: Dict[str, Any]) -> bool:
    return (
        user.get("role") == "core"
        and (user.get("email") or "").strip().lower() == MAIN_ADMIN_EMAIL
    )


def require_roles(*roles: str) -> Callable[[AuthContext], AuthContext]:
    allowed = set(roles)

    async def _guard(auth: AuthContext = Depends(get_current_auth)) -> AuthContext:
        if auth.role not in allowed:
            raise HTTPException(
                status_code=403,
                detail=f"Forbidden: requires role {' or '.join(roles)}",
            )
        return auth

    return _guard


def require_main_admin() -> Callable[[AuthContext], AuthContext]:
    async def _guard(auth: AuthContext = Depends(get_current_auth)) -> AuthContext:
        if auth.role != "core" or (auth.email or "").strip().lower() != MAIN_ADMIN_EMAIL:
            raise HTTPException(
                status_code=403,
                detail="Forbidden: restricted to main ACM administrator account",
            )
        return auth

    return _guard
