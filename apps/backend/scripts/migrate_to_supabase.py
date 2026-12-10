"""Seed existing local acm-codehub-data JSON files and auth credentials into Supabase Postgres."""

from __future__ import annotations

import asyncio
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import load_config
from app.db import AuthCredentialRow, DocumentRecord, create_db_engine, init_db
from app.services import DataRepository, hash_password
from app.storage import (
    LocalFileStorageService,
    compute_blob_sha,
    serialize_storage_payload,
)


async def migrate() -> None:
    cfg = load_config()
    db_url = cfg.database_url
    if not db_url:
        raise RuntimeError(
            "No POSTGRES_URL / DATABASE_URL configured. Pull env vars or check .env.local."
        )

    engine = create_db_engine(db_url)
    print("Initializing Supabase tables...", flush=True)
    init_db(engine)

    local_store = LocalFileStorageService(cfg.data_dir)
    files = await local_store.list("")
    print(f"Found {len(files)} files in {cfg.data_dir}", flush=True)

    now = datetime.now(timezone.utc)
    now_iso = now.isoformat().replace("+00:00", "Z")
    doc_rows = []
    for rel_path in files:
        read_res = await local_store.read(rel_path)
        if read_res is None:
            continue
        serialized = serialize_storage_payload(read_res.data)
        doc_rows.append(
            {
                "path": rel_path,
                "collection": rel_path.split("/", 1)[0],
                "content": serialized,
                "sha": compute_blob_sha(serialized),
                "updated_at": now,
            }
        )

    cred_path = Path(cfg.auth_store_dir) / "credentials.json"
    cred_by_uid = {}
    scrypt_supported = hasattr(hashlib, "scrypt")
    default_hash = hash_password("CodeHub@123")

    if cred_path.exists():
        cred_data = json.loads(cred_path.read_text(encoding="utf-8"))
        for rec in cred_data.get("credentials", []):
            pw_hash = rec.get("passwordHash", "")
            if pw_hash and not scrypt_supported and not str(pw_hash).startswith("pbkdf2:"):
                pw_hash = default_hash
            cred_by_uid[rec["userId"]] = {
                "user_id": rec["userId"],
                "email": rec["email"].strip().lower(),
                "password_hash": pw_hash,
                "role": rec["role"],
                "invite_token": rec.get("inviteToken"),
                "invite_expires_at": rec.get("inviteExpiresAt"),
                "reset_token": rec.get("resetToken"),
                "reset_expires_at": rec.get("resetExpiresAt"),
                "email_verified": bool(rec.get("emailVerified", False)),
                "updated_at": rec.get("updatedAt") or now_iso,
            }

    local_repo = DataRepository(local_store)
    for user in await local_repo.get_all_users():
        if user["id"] not in cred_by_uid:
            cred_by_uid[user["id"]] = {
                "user_id": user["id"],
                "email": user["email"].strip().lower(),
                "password_hash": default_hash,
                "role": user["role"],
                "invite_token": None,
                "invite_expires_at": None,
                "reset_token": None,
                "reset_expires_at": None,
                "email_verified": True,
                "updated_at": now_iso,
            }

    cred_rows = list(cred_by_uid.values())

    def _batch_upsert() -> None:
        with Session(engine) as session:
            with session.begin():
                if doc_rows:
                    stmt = pg_insert(DocumentRecord).values(doc_rows)
                    stmt = stmt.on_conflict_do_update(
                        index_elements=[DocumentRecord.path],
                        set_={
                            "collection": stmt.excluded.collection,
                            "content": stmt.excluded.content,
                            "sha": stmt.excluded.sha,
                            "updated_at": stmt.excluded.updated_at,
                        },
                    )
                    session.execute(stmt)
                if cred_rows:
                    c_stmt = pg_insert(AuthCredentialRow).values(cred_rows)
                    c_stmt = c_stmt.on_conflict_do_update(
                        index_elements=[AuthCredentialRow.user_id],
                        set_={
                            "email": c_stmt.excluded.email,
                            "password_hash": c_stmt.excluded.password_hash,
                            "role": c_stmt.excluded.role,
                            "invite_token": c_stmt.excluded.invite_token,
                            "invite_expires_at": c_stmt.excluded.invite_expires_at,
                            "reset_token": c_stmt.excluded.reset_token,
                            "reset_expires_at": c_stmt.excluded.reset_expires_at,
                            "email_verified": c_stmt.excluded.email_verified,
                            "updated_at": c_stmt.excluded.updated_at,
                        },
                    )
                    session.execute(c_stmt)

    await asyncio.to_thread(_batch_upsert)
    print(
        f"Upserted {len(doc_rows)} documents and {len(cred_rows)} auth credentials into Supabase.",
        flush=True,
    )


if __name__ == "__main__":
    asyncio.run(migrate())
