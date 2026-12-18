from __future__ import annotations

import argparse
import asyncio
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import load_config
from app.services import (
    AuditService,
    DataRepository,
    LeaderboardService,
    SyncService,
    create_redis_client,
)
from app.storage import create_storage_service

IST_TZ = timezone(timedelta(hours=5, minutes=30))
DEFAULT_SYNC_TIMEOUT_SECONDS = 1800


async def run_sync_processor() -> dict:
    config = load_config()
    redis_client = create_redis_client(config)
    try:
        storage = create_storage_service(config, redis_client=redis_client)
        repo = DataRepository(storage)
        audit = AuditService(repo)
        leaderboard = LeaderboardService(
            repo,
            redis_client=redis_client,
            enable_cache=config.enable_cache,
        )
        sync_service = SyncService(
            repo, leaderboard, config.allow_live_cp_fetch, audit=audit
        )
        raw_timeout = os.getenv("WORKER_SYNC_TIMEOUT_SECONDS", "").strip()
        timeout_s = (
            max(60, int(raw_timeout))
            if raw_timeout.isdigit()
            else DEFAULT_SYNC_TIMEOUT_SECONDS
        )
        summary = await asyncio.wait_for(
            sync_service.sync_all_members(), timeout=timeout_s
        )
        print(
            f"[worker:sync_processor] Synced={summary['syncedCount']} "
            f"Failed={summary['failedCount']}"
        )
        return summary
    finally:
        await redis_client.aclose()


async def start_schedulers() -> None:
    print("[worker] Scheduling daily CP synchronization at 00:00 Asia/Kolkata")
    while True:
        now_ist = datetime.now(IST_TZ)
        next_midnight = (now_ist + timedelta(days=1)).replace(
            hour=0, minute=0, second=0, microsecond=0
        )
        wait_sec = max(1.0, (next_midnight - now_ist).total_seconds())
        await asyncio.sleep(wait_sec)
        try:
            await run_sync_processor()
        except Exception as exc:
            print(f"[worker] Scheduled sync failed: {exc}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="ACM CodeHub Python Sync Worker")
    parser.add_argument(
        "--once",
        action="store_true",
        help="Run sync once immediately and exit instead of scheduling daily midnight runs.",
    )
    args = parser.parse_args()
    if args.once:
        summary = asyncio.run(run_sync_processor())
        if summary.get("failedCount", 0) > 0 and summary.get("syncedCount", 0) == 0:
            sys.exit(1)
    else:
        asyncio.run(start_schedulers())
