from __future__ import annotations

import asyncio
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, Deque, Dict, Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import AppConfig, load_config
from .dependencies import AppState
from .routers import (
    achievements_router,
    admin_router,
    analytics_router,
    auth_router,
    leaderboard_router,
    mentors_router,
    notifications_router,
    potd_router,
    profiles_router,
    users_router,
)
from .services import (
    AuditService,
    BaseAuthStore,
    BaseRedisClient,
    ContestCalendarService,
    DataRepository,
    LeaderboardService,
    PotdAutoDetectService,
    SyncService,
    create_auth_store,
    create_redis_client,
    ensure_seed_auth_credentials,
)
from .storage import ConflictError, NotFoundError, StorageService, create_storage_service

IST_TZ = timezone(timedelta(hours=5, minutes=30))


async def _daily_sync_loop(sync_service: SyncService) -> None:
    while True:
        now_ist = datetime.now(IST_TZ)
        next_midnight = (now_ist + timedelta(days=1)).replace(
            hour=0, minute=0, second=0, microsecond=0
        )
        wait_seconds = max(1.0, (next_midnight - now_ist).total_seconds())
        await asyncio.sleep(wait_seconds)
        try:
            print("[cron] Starting daily CP profile synchronization...")
            summary = await sync_service.sync_all_members()
            print(
                f"[cron] Sync complete: {summary['syncedCount']} ok, "
                f"{summary['failedCount']} failed"
            )
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            print(f"[cron] Daily sync error: {exc}")


import ipaddress
import logging
import os as _os

logger = logging.getLogger("acm_codehub")


def _extract_client_ip(request: Request) -> str:
    # Prefer platform-set header on Vercel; avoid trusting spoofable leftmost XFF.
    for hdr in ("x-vercel-forwarded-for", "cf-connecting-ip", "x-real-ip"):
        raw = (request.headers.get(hdr) or "").split(",")[0].strip()
        if raw:
            try:
                return str(ipaddress.ip_address(raw))
            except ValueError:
                pass
    forwarded_for = (request.headers.get("x-forwarded-for") or "").strip()
    if forwarded_for:
        candidate = forwarded_for.split(",")[-1].strip()
        try:
            return str(ipaddress.ip_address(candidate))
        except ValueError:
            pass
    host = request.client.host if request.client else "unknown"
    try:
        return str(ipaddress.ip_address(host))
    except ValueError:
        return "unknown"


def _add_security_headers(response: Any) -> Any:
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Permissions-Policy", "geolocation=(), microphone=(), camera=()")
    response.headers.setdefault(
        "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
    )
    return response


def create_app(
    config: Optional[AppConfig] = None,
    storage: Optional[StorageService] = None,
    auth_store: Optional[BaseAuthStore] = None,
    redis_client: Optional[BaseRedisClient] = None,
) -> FastAPI:
    cfg = config or load_config()
    redis = redis_client or create_redis_client(cfg)
    store = storage or create_storage_service(cfg, redis_client=redis)
    auth = auth_store or create_auth_store(cfg, redis_client=redis)
    repo = DataRepository(store)
    audit = AuditService(repo)
    leaderboard_service = LeaderboardService(
        repo,
        redis_client=redis,
        enable_cache=cfg.enable_cache,
    )
    sync_service = SyncService(
        repo, leaderboard_service, cfg.allow_live_cp_fetch, audit
    )
    auto_detect = PotdAutoDetectService(repo, audit)
    contest_calendar = ContestCalendarService(
        repo,
        cfg.allow_live_cp_fetch,
        enable_cache=cfg.enable_cache,
        redis_client=redis,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        await ensure_seed_auth_credentials(repo, auth, node_env=cfg.node_env)
        cron_task: Optional[asyncio.Task[Any]] = None
        if cfg.enable_cron:
            cron_task = asyncio.create_task(_daily_sync_loop(sync_service))
        try:
            yield
        finally:
            if cron_task is not None:
                cron_task.cancel()
                try:
                    await cron_task
                except asyncio.CancelledError:
                    pass
            await redis.aclose()

    is_prod = cfg.node_env.lower() == "production" or _os.getenv("VERCEL") == "1"
    app = FastAPI(
        title="ACM Ascent API",
        version="1.0.0",
        description=(
            "Centralized Competitive Programming Management Platform REST API "
            "powered by Python FastAPI and GitHub/Local JSON storage."
        ),
        docs_url=None if is_prod else "/api/docs",
        openapi_url=None if is_prod else "/api/openapi.json",
        lifespan=lifespan,
    )

    app.state.container = AppState(
        config=cfg,
        storage=store,
        auth_store=auth,
        repo=repo,
        audit=audit,
        leaderboard_service=leaderboard_service,
        sync_service=sync_service,
        auto_detect=auto_detect,
        contest_calendar=contest_calendar,
        redis_client=redis,
    )

    allowed_origins: list[str] = []
    if cfg.frontend_url and cfg.frontend_url != "*":
        allowed_origins.append(cfg.frontend_url.rstrip("/"))
    for _env_key in ("VERCEL_PROJECT_PRODUCTION_URL",):
        _host = _os.getenv(_env_key)
        if _host:
            _origin = f"https://{_host}".rstrip("/")
            if _origin not in allowed_origins:
                allowed_origins.append(_origin)
    if not is_prod:
        for _env_key in ("VERCEL_URL", "VERCEL_BRANCH_URL"):
            _host = _os.getenv(_env_key)
            if _host:
                _origin = f"https://{_host}".rstrip("/")
                if _origin not in allowed_origins:
                    allowed_origins.append(_origin)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Accept"],
    )

    rate_buckets: Dict[str, Deque[float]] = defaultdict(deque)
    last_evict = 0.0
    strict_auth_paths = {
        "/api/auth/login",
        "/api/auth/forgot-password",
        "/api/auth/reset-password",
        "/api/auth/register-invite",
    }

    @app.middleware("http")
    async def security_and_rate_limit(request: Request, call_next):
        nonlocal last_evict
        if request.url.path.startswith("/api"):
            client_ip = _extract_client_ip(request)
            is_auth_sensitive = request.url.path in strict_auth_paths
            is_write_req = request.method not in ("GET", "HEAD", "OPTIONS")
            bucket_scope = f"auth:{client_ip}" if is_auth_sensitive else f"ip:{client_ip}"
            req_limit = 20 if is_auth_sensitive else 300
            if redis.enabled and (is_auth_sensitive or is_write_req):
                allowed, _remaining, reset_in = await redis.check_rate_limit(
                    bucket_scope, limit=req_limit, window_seconds=60
                )
                if not allowed:
                    return _add_security_headers(
                        JSONResponse(
                            status_code=429,
                            headers={"Retry-After": str(reset_in)},
                            content={
                                "error": "Too many requests, please try again later."
                            },
                        )
                    )
            else:
                now = time.monotonic()
                if now - last_evict > 60.0 or len(rate_buckets) > 5000:
                    last_evict = now
                    stale_keys = [
                        k for k, v in rate_buckets.items() if not v or now - v[-1] > 60.0
                    ]
                    for k in stale_keys:
                        rate_buckets.pop(k, None)
                    if len(rate_buckets) > 10_000:
                        for k in list(rate_buckets.keys())[: len(rate_buckets) - 5000]:
                            rate_buckets.pop(k, None)
                q = rate_buckets[bucket_scope]
                while q and now - q[0] > 60.0:
                    q.popleft()
                if len(q) >= req_limit:
                    retry_after = max(1, int(60.0 - (now - q[0]))) if q else 60
                    return _add_security_headers(
                        JSONResponse(
                            status_code=429,
                            headers={"Retry-After": str(retry_after)},
                            content={
                                "error": "Too many requests, please try again later."
                            },
                        )
                    )
                q.append(now)

        response = await call_next(request)
        return _add_security_headers(response)

    @app.exception_handler(HTTPException)
    async def http_exc_handler(_req: Request, exc: HTTPException):
        detail = exc.detail if isinstance(exc.detail, str) else "Request failed"
        return JSONResponse(status_code=exc.status_code, content={"error": detail})

    @app.exception_handler(RequestValidationError)
    async def validation_exc_handler(_req: Request, exc: RequestValidationError):
        details = [
            {
                "path": ".".join(str(p) for p in err.get("loc", [])),
                "message": err.get("msg", "Invalid value"),
            }
            for err in exc.errors()
        ]
        return JSONResponse(
            status_code=400,
            content={"error": "Validation failed", "details": details},
        )

    @app.exception_handler(ConflictError)
    async def conflict_exc_handler(_req: Request, exc: ConflictError):
        return JSONResponse(status_code=409, content={"error": str(exc)})

    @app.exception_handler(NotFoundError)
    async def not_found_exc_handler(_req: Request, exc: NotFoundError):
        return JSONResponse(status_code=404, content={"error": str(exc)})

    @app.exception_handler(Exception)
    async def generic_exc_handler(req: Request, exc: Exception):
        logger.exception("Unhandled error on %s %s: %s", req.method, req.url.path, exc)
        return JSONResponse(
            status_code=500, content={"error": "Internal server error"}
        )

    @app.get("/api/health")
    async def health():
        redis_status = "disabled"
        if redis.enabled:
            redis_status = "connected" if await redis.ping() else "degraded"
        return {
            "status": "ok",
            "liveCpFetch": cfg.allow_live_cp_fetch,
            "redis": redis_status if not is_prod else ("ok" if redis_status != "degraded" else "degraded"),
            "timestamp": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        }

    if not is_prod:
        @app.get("/api/docs.json")
        async def docs_json():
            return app.openapi()

    for router in (
        auth_router,
        users_router,
        mentors_router,
        profiles_router,
        potd_router,
        analytics_router,
        leaderboard_router,
        notifications_router,
        achievements_router,
        admin_router,
    ):
        app.include_router(router)

    return app
