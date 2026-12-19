from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import os
import secrets
import string
import time
import uuid
from abc import ABC, abstractmethod
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from sqlalchemy import Engine, delete, select
from sqlalchemy.orm import Session

from ..config import AppConfig
from ..db import AuthCredentialRow, RevokedTokenRow, create_db_engine, init_db
from ..storage import WriteQueue


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(val: str) -> bytes:
    pad = "=" * (-len(val) % 4)
    return base64.urlsafe_b64decode(val + pad)


def generate_temp_password(length: int = 12) -> str:
    """Generate a random temporary password with upper, lower, digit, and symbol."""
    upper = "ABCDEFGHJKLMNPQRSTUVWXYZ"
    lower = "abcdefghijkmnopqrstuvwxyz"
    digits = "23456789"
    symbols = "@#$!%&*"
    pool = upper + lower + digits + symbols
    chars = [
        secrets.choice(upper),
        secrets.choice(lower),
        secrets.choice(digits),
        secrets.choice(symbols),
        *[secrets.choice(pool) for _ in range(max(0, length - 4))],
    ]
    secrets.SystemRandom().shuffle(chars)
    return "".join(chars)


def hash_password(password: str) -> str:
    salt = os.urandom(16).hex()
    derived = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        120_000,
        dklen=64,
    ).hex()
    return f"pbkdf2:{salt}:{derived}"


def verify_password(password: str, stored_hash: str) -> bool:
    parts = stored_hash.split(":")
    if len(parts) == 3 and parts[0] == "pbkdf2":
        _, salt, key_hex = parts
        if not salt or not key_hex:
            return False
        try:
            derived = hashlib.pbkdf2_hmac(
                "sha256",
                password.encode("utf-8"),
                salt.encode("utf-8"),
                120_000,
                dklen=64,
            )
            key_buf = bytes.fromhex(key_hex)
        except ValueError:
            return False
        return len(derived) == len(key_buf) and hmac.compare_digest(derived, key_buf)

    if len(parts) == 2 and hasattr(hashlib, "scrypt"):
        salt, key_hex = parts
        if not salt or not key_hex:
            return False
        try:
            derived = hashlib.scrypt(
                password.encode("utf-8"),
                salt=salt.encode("utf-8"),
                n=16384,
                r=8,
                p=1,
                dklen=64,
            )
            key_buf = bytes.fromhex(key_hex)
        except ValueError:
            return False
        return len(derived) == len(key_buf) and hmac.compare_digest(derived, key_buf)

    return False


class BaseAuthStore(ABC):
    """Shared JWT signing/verification + credential contract."""

    def __init__(self, jwt_secret: str) -> None:
        self.jwt_secret = jwt_secret

    def sign_token(
        self, payload: Dict[str, Any], ttl_seconds: int = 86400 * 7
    ) -> str:
        now = time.time()
        full = {
            **payload,
            "jti": str(uuid.uuid4()),
            "iat": now,
            "exp": int(now) + ttl_seconds,
        }
        header_b64 = _b64url_encode(
            json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode(
                "utf-8"
            )
        )
        body_b64 = _b64url_encode(
            json.dumps(full, separators=(",", ":")).encode("utf-8")
        )
        sig_bytes = hmac.new(
            self.jwt_secret.encode("utf-8"),
            f"{header_b64}.{body_b64}".encode("utf-8"),
            hashlib.sha256,
        ).digest()
        return f"{header_b64}.{body_b64}.{_b64url_encode(sig_bytes)}"

    def _decode_verified_jwt(self, token: str) -> Optional[Dict[str, Any]]:
        parts = token.split(".")
        if len(parts) != 3:
            return None
        header_b64, body_b64, sig = parts
        expected_bytes = hmac.new(
            self.jwt_secret.encode("utf-8"),
            f"{header_b64}.{body_b64}".encode("utf-8"),
            hashlib.sha256,
        ).digest()
        expected_sig = _b64url_encode(expected_bytes)
        if len(sig) != len(expected_sig) or not hmac.compare_digest(sig, expected_sig):
            return None
        try:
            payload = json.loads(_b64url_decode(body_b64).decode("utf-8"))
        except Exception:
            return None
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload

    @abstractmethod
    async def has_any_credentials(self) -> bool:
        raise NotImplementedError

    @abstractmethod
    async def is_token_revoked(self, jti: str) -> bool:
        raise NotImplementedError

    async def verify_token(self, token: str) -> Optional[Dict[str, Any]]:
        payload = self._decode_verified_jwt(token)
        if payload is None:
            return None
        if await self.is_token_revoked(str(payload.get("jti", ""))):
            return None
        return payload

    @abstractmethod
    async def find_by_email(self, email: str) -> Optional[Dict[str, Any]]:
        raise NotImplementedError

    @abstractmethod
    async def find_by_user_id(self, user_id: str) -> Optional[Dict[str, Any]]:
        raise NotImplementedError

    @abstractmethod
    async def find_by_invite_token(self, invite_token: str) -> Optional[Dict[str, Any]]:
        raise NotImplementedError

    @abstractmethod
    async def upsert_credential(self, record: Dict[str, Any]) -> None:
        raise NotImplementedError

    @abstractmethod
    async def delete_credential(self, user_id: str) -> bool:
        raise NotImplementedError

    @abstractmethod
    async def create_invite(self, user_id: str, email: str, role: str) -> str:
        raise NotImplementedError

    @abstractmethod
    async def accept_invite(
        self, invite_token: str, password: str
    ) -> Optional[Dict[str, Any]]:
        raise NotImplementedError

    @abstractmethod
    async def create_password_reset(self, email: str) -> Optional[str]:
        raise NotImplementedError

    @abstractmethod
    async def reset_password_with_user(
        self, token: str, new_password: str
    ) -> Optional[str]:
        raise NotImplementedError

    async def reset_password(self, token: str, new_password: str) -> bool:
        return (await self.reset_password_with_user(token, new_password)) is not None

    @abstractmethod
    async def revoke_token(self, jti: str) -> None:
        raise NotImplementedError


class AuthStore(BaseAuthStore):
    """Local file-backed authentication store outside acm-codehub-data."""

    def __init__(self, auth_store_dir: str, jwt_secret: str) -> None:
        super().__init__(jwt_secret)
        self.file_path = Path(auth_store_dir) / "credentials.json"
        self.write_queue = WriteQueue()

    def _load(self) -> Dict[str, Any]:
        try:
            return json.loads(self.file_path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return {"credentials": [], "revokedTokens": []}

    def _save(self, data: Dict[str, Any]) -> None:
        self.file_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.file_path.with_name(f"{self.file_path.name}.{uuid.uuid4().hex}.tmp")
        tmp.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
        try:
            os.chmod(tmp, 0o600)
        except OSError:
            pass
        tmp.replace(self.file_path)

    async def has_any_credentials(self) -> bool:
        return len(self._load().get("credentials", [])) > 0

    async def is_token_revoked(self, jti: str) -> bool:
        data = self._load()
        return jti in data.get("revokedTokens", [])

    async def find_by_email(self, email: str) -> Optional[Dict[str, Any]]:
        data = self._load()
        target = email.strip().lower()
        return next(
            (c for c in data["credentials"] if c["email"].lower() == target), None
        )

    async def find_by_user_id(self, user_id: str) -> Optional[Dict[str, Any]]:
        data = self._load()
        return next(
            (c for c in data["credentials"] if c["userId"] == user_id), None
        )

    async def find_by_invite_token(self, invite_token: str) -> Optional[Dict[str, Any]]:
        data = self._load()
        return next(
            (c for c in data["credentials"] if c.get("inviteToken") == invite_token),
            None,
        )

    async def upsert_credential(self, record: Dict[str, Any]) -> None:
        async def _task() -> None:
            data = self._load()
            idx = next(
                (
                    i
                    for i, c in enumerate(data["credentials"])
                    if c["userId"] == record["userId"]
                ),
                -1,
            )
            if idx >= 0:
                data["credentials"][idx] = record
            else:
                data["credentials"].append(record)
            self._save(data)

        await self.write_queue.enqueue("auth-store", _task)

    async def delete_credential(self, user_id: str) -> bool:
        async def _task() -> bool:
            data = self._load()
            before = len(data["credentials"])
            data["credentials"] = [
                c for c in data["credentials"] if c.get("userId") != user_id
            ]
            if len(data["credentials"]) == before:
                return False
            self._save(data)
            return True

        return await self.write_queue.enqueue("auth-store", _task)

    async def create_invite(self, user_id: str, email: str, role: str) -> str:
        token = os.urandom(24).hex()
        expires_at = (
            (datetime.now(timezone.utc) + timedelta(days=7))
            .isoformat()
            .replace("+00:00", "Z")
        )
        await self.upsert_credential(
            {
                "userId": user_id,
                "email": email.lower(),
                "passwordHash": "",
                "role": role,
                "inviteToken": token,
                "inviteExpiresAt": expires_at,
                "emailVerified": False,
                "updatedAt": _utc_now_iso(),
            }
        )
        return token

    async def accept_invite(
        self, invite_token: str, password: str
    ) -> Optional[Dict[str, Any]]:
        async def _task() -> Optional[Dict[str, Any]]:
            data = self._load()
            rec = next(
                (c for c in data["credentials"] if c.get("inviteToken") == invite_token),
                None,
            )
            if not rec:
                return None
            exp = rec.get("inviteExpiresAt")
            if (
                exp
                and time.time()
                > datetime.fromisoformat(exp.replace("Z", "+00:00")).timestamp()
            ):
                return None
            rec["passwordHash"] = hash_password(password)
            rec.pop("inviteToken", None)
            rec.pop("inviteExpiresAt", None)
            rec["emailVerified"] = True
            rec["updatedAt"] = _utc_now_iso()
            self._save(data)
            return rec

        return await self.write_queue.enqueue("auth-store", _task)

    async def create_password_reset(self, email: str) -> Optional[str]:
        async def _task() -> Optional[str]:
            data = self._load()
            target = email.strip().lower()
            rec = next(
                (c for c in data["credentials"] if c["email"].lower() == target),
                None,
            )
            if not rec:
                return None
            token = os.urandom(20).hex()
            rec["resetToken"] = token
            rec["resetExpiresAt"] = (
                (datetime.now(timezone.utc) + timedelta(hours=1))
                .isoformat()
                .replace("+00:00", "Z")
            )
            rec["updatedAt"] = _utc_now_iso()
            self._save(data)
            return token

        return await self.write_queue.enqueue("auth-store", _task)

    async def reset_password_with_user(
        self, token: str, new_password: str
    ) -> Optional[str]:
        async def _task() -> Optional[str]:
            data = self._load()
            rec = next(
                (c for c in data["credentials"] if c.get("resetToken") == token),
                None,
            )
            if not rec:
                return None
            exp = rec.get("resetExpiresAt")
            if (
                exp
                and time.time()
                > datetime.fromisoformat(exp.replace("Z", "+00:00")).timestamp()
            ):
                return None
            rec["passwordHash"] = hash_password(new_password)
            rec.pop("resetToken", None)
            rec.pop("resetExpiresAt", None)
            rec["updatedAt"] = _utc_now_iso()
            self._save(data)
            return str(rec["userId"])

        return await self.write_queue.enqueue("auth-store", _task)

    async def revoke_token(self, jti: str) -> None:
        async def _task() -> None:
            data = self._load()
            revoked = data.setdefault("revokedTokens", [])
            if jti not in revoked:
                revoked.append(jti)
                if len(revoked) > 5000:
                    data["revokedTokens"] = revoked[-5000:]
                self._save(data)

        await self.write_queue.enqueue("auth-store", _task)


class SqlAlchemyAuthStore(BaseAuthStore):
    """Supabase / PostgreSQL-backed auth store using SQLAlchemy ORM."""

    def __init__(
        self,
        engine: Engine,
        jwt_secret: str,
        create_tables: bool = True,
        *,
        redis_client: Optional[Any] = None,
        enable_cache: bool = True,
        revoked_ttl_seconds: int = 300,
    ) -> None:
        super().__init__(jwt_secret)
        self.engine = engine
        self.redis = redis_client
        self.enable_cache = enable_cache
        self.revoked_ttl_seconds = revoked_ttl_seconds
        if create_tables:
            init_db(self.engine)

    @property
    def _redis_cache_active(self) -> bool:
        return bool(self.enable_cache and self.redis is not None and self.redis.enabled)

    @staticmethod
    def _to_dict(row: Optional[AuthCredentialRow]) -> Optional[Dict[str, Any]]:
        if row is None:
            return None
        out: Dict[str, Any] = {
            "userId": row.user_id,
            "email": row.email,
            "passwordHash": row.password_hash,
            "role": row.role,
            "emailVerified": row.email_verified,
            "updatedAt": row.updated_at,
        }
        if row.invite_token:
            out["inviteToken"] = row.invite_token
        if row.invite_expires_at:
            out["inviteExpiresAt"] = row.invite_expires_at
        if row.reset_token:
            out["resetToken"] = row.reset_token
        if row.reset_expires_at:
            out["resetExpiresAt"] = row.reset_expires_at
        return out

    async def has_any_credentials(self) -> bool:
        def _query() -> bool:
            with Session(self.engine) as session:
                return (
                    session.execute(select(AuthCredentialRow.user_id).limit(1)).first()
                    is not None
                )

        return await asyncio.to_thread(_query)

    async def is_token_revoked(self, jti: str) -> bool:
        if not jti:
            return False

        if self._redis_cache_active:
            revoked_key = self.redis.key("auth", "revoked", "set")
            cached = await self.redis.get_json(revoked_key)
            if isinstance(cached, list):
                return jti in cached

            def _fetch_revoked_jtis() -> List[str]:
                with Session(self.engine) as session:
                    return list(
                        session.execute(
                            select(RevokedTokenRow.jti)
                            .order_by(RevokedTokenRow.revoked_at.desc())
                            .limit(5000)
                        )
                        .scalars()
                        .all()
                    )

            jtis = await asyncio.to_thread(_fetch_revoked_jtis)
            await self.redis.set_json(
                revoked_key,
                jtis,
                ttl_seconds=self.revoked_ttl_seconds,
                jitter=False,
            )
            return jti in jtis

        def _query() -> bool:
            with Session(self.engine) as session:
                return session.get(RevokedTokenRow, jti) is not None

        return await asyncio.to_thread(_query)

    async def find_by_email(self, email: str) -> Optional[Dict[str, Any]]:
        target = email.strip().lower()

        def _query() -> Optional[Dict[str, Any]]:
            with Session(self.engine) as session:
                row = session.execute(
                    select(AuthCredentialRow).where(AuthCredentialRow.email == target)
                ).scalar_one_or_none()
                return self._to_dict(row)

        return await asyncio.to_thread(_query)

    async def find_by_user_id(self, user_id: str) -> Optional[Dict[str, Any]]:
        def _query() -> Optional[Dict[str, Any]]:
            with Session(self.engine) as session:
                return self._to_dict(session.get(AuthCredentialRow, user_id))

        return await asyncio.to_thread(_query)

    async def find_by_invite_token(self, invite_token: str) -> Optional[Dict[str, Any]]:
        def _query() -> Optional[Dict[str, Any]]:
            with Session(self.engine) as session:
                row = session.execute(
                    select(AuthCredentialRow).where(
                        AuthCredentialRow.invite_token == invite_token
                    )
                ).scalar_one_or_none()
                return self._to_dict(row)

        return await asyncio.to_thread(_query)

    async def upsert_credential(self, record: Dict[str, Any]) -> None:
        def _write() -> None:
            with Session(self.engine) as session:
                with session.begin():
                    row = session.get(AuthCredentialRow, record["userId"])
                    if row is None:
                        row = AuthCredentialRow(
                            user_id=record["userId"],
                            email=record["email"].strip().lower(),
                            password_hash=record.get("passwordHash", ""),
                            role=record["role"],
                            invite_token=record.get("inviteToken"),
                            invite_expires_at=record.get("inviteExpiresAt"),
                            reset_token=record.get("resetToken"),
                            reset_expires_at=record.get("resetExpiresAt"),
                            email_verified=bool(record.get("emailVerified", False)),
                            updated_at=record.get("updatedAt") or _utc_now_iso(),
                        )
                        session.add(row)
                    else:
                        row.email = record["email"].strip().lower()
                        row.password_hash = record.get("passwordHash", "")
                        row.role = record["role"]
                        row.invite_token = record.get("inviteToken")
                        row.invite_expires_at = record.get("inviteExpiresAt")
                        row.reset_token = record.get("resetToken")
                        row.reset_expires_at = record.get("resetExpiresAt")
                        row.email_verified = bool(record.get("emailVerified", False))
                        row.updated_at = record.get("updatedAt") or _utc_now_iso()

        await asyncio.to_thread(_write)

    async def delete_credential(self, user_id: str) -> bool:
        def _delete() -> bool:
            with Session(self.engine) as session:
                with session.begin():
                    res = session.execute(
                        delete(AuthCredentialRow).where(
                            AuthCredentialRow.user_id == user_id
                        )
                    )
                    return (res.rowcount or 0) > 0

        return await asyncio.to_thread(_delete)

    async def create_invite(self, user_id: str, email: str, role: str) -> str:
        token = os.urandom(24).hex()
        expires_at = (
            (datetime.now(timezone.utc) + timedelta(days=7))
            .isoformat()
            .replace("+00:00", "Z")
        )
        await self.upsert_credential(
            {
                "userId": user_id,
                "email": email.lower(),
                "passwordHash": "",
                "role": role,
                "inviteToken": token,
                "inviteExpiresAt": expires_at,
                "emailVerified": False,
                "updatedAt": _utc_now_iso(),
            }
        )
        return token

    async def accept_invite(
        self, invite_token: str, password: str
    ) -> Optional[Dict[str, Any]]:
        def _write() -> Optional[Dict[str, Any]]:
            with Session(self.engine) as session:
                with session.begin():
                    row = session.execute(
                        select(AuthCredentialRow).where(
                            AuthCredentialRow.invite_token == invite_token
                        )
                    ).scalar_one_or_none()
                    if row is None:
                        return None
                    if (
                        row.invite_expires_at
                        and time.time()
                        > datetime.fromisoformat(
                            row.invite_expires_at.replace("Z", "+00:00")
                        ).timestamp()
                    ):
                        return None
                    row.password_hash = hash_password(password)
                    row.invite_token = None
                    row.invite_expires_at = None
                    row.email_verified = True
                    row.updated_at = _utc_now_iso()
                    return self._to_dict(row)

        return await asyncio.to_thread(_write)

    async def create_password_reset(self, email: str) -> Optional[str]:
        target = email.strip().lower()

        def _write() -> Optional[str]:
            with Session(self.engine) as session:
                with session.begin():
                    row = session.execute(
                        select(AuthCredentialRow).where(
                            AuthCredentialRow.email == target
                        )
                    ).scalar_one_or_none()
                    if row is None:
                        return None
                    token = os.urandom(20).hex()
                    row.reset_token = token
                    row.reset_expires_at = (
                        (datetime.now(timezone.utc) + timedelta(hours=1))
                        .isoformat()
                        .replace("+00:00", "Z")
                    )
                    row.updated_at = _utc_now_iso()
                    return token

        return await asyncio.to_thread(_write)

    async def reset_password_with_user(
        self, token: str, new_password: str
    ) -> Optional[str]:
        def _write() -> Optional[str]:
            with Session(self.engine) as session:
                with session.begin():
                    row = session.execute(
                        select(AuthCredentialRow).where(
                            AuthCredentialRow.reset_token == token
                        )
                    ).scalar_one_or_none()
                    if row is None:
                        return None
                    if (
                        row.reset_expires_at
                        and time.time()
                        > datetime.fromisoformat(
                            row.reset_expires_at.replace("Z", "+00:00")
                        ).timestamp()
                    ):
                        return None
                    row.password_hash = hash_password(new_password)
                    row.reset_token = None
                    row.reset_expires_at = None
                    row.updated_at = _utc_now_iso()
                    return str(row.user_id)

        return await asyncio.to_thread(_write)

    async def revoke_token(self, jti: str) -> None:
        now = datetime.now(timezone.utc)

        def _write() -> None:
            with Session(self.engine) as session:
                with session.begin():
                    dialect = self.engine.dialect.name
                    if dialect == "postgresql":
                        from sqlalchemy.dialects.postgresql import insert as pg_insert

                        session.execute(
                            pg_insert(RevokedTokenRow)
                            .values(jti=jti, revoked_at=now)
                            .on_conflict_do_nothing(index_elements=["jti"])
                        )
                    elif dialect == "sqlite":
                        from sqlalchemy.dialects.sqlite import insert as sqlite_insert

                        session.execute(
                            sqlite_insert(RevokedTokenRow)
                            .values(jti=jti, revoked_at=now)
                            .on_conflict_do_nothing(index_elements=["jti"])
                        )
                    elif session.get(RevokedTokenRow, jti) is None:
                        session.add(RevokedTokenRow(jti=jti, revoked_at=now))
                    # Prune oldest beyond 5000
                    keep_sub = (
                        select(RevokedTokenRow.jti)
                        .order_by(RevokedTokenRow.revoked_at.desc())
                        .limit(5000)
                    )
                    session.execute(
                        delete(RevokedTokenRow).where(
                            RevokedTokenRow.jti.notin_(keep_sub)
                        )
                    )

        await asyncio.to_thread(_write)
        if self.redis is not None and self.redis.enabled:
            await self.redis.unlink([self.redis.key("auth", "revoked", "set")])


def create_auth_store(
    config: AppConfig, redis_client: Optional[Any] = None
) -> BaseAuthStore:
    if config.storage_driver == "supabase":
        engine = create_db_engine(config.database_url)
        return SqlAlchemyAuthStore(
            engine,
            config.jwt_secret,
            redis_client=redis_client,
            enable_cache=config.enable_cache,
        )
    return AuthStore(config.auth_store_dir, config.jwt_secret)


async def ensure_seed_auth_credentials(
    repo: Any, auth_store: BaseAuthStore, *, node_env: str = "development"
) -> None:
    if isinstance(auth_store, SqlAlchemyAuthStore) and await auth_store.has_any_credentials():
        return
    if node_env.lower() == "production" and os.getenv("ALLOW_DEFAULT_SEED", "").lower() != "true":
        return
    users = await repo.get_all_users()
    seed_password = os.getenv("BOOTSTRAP_SEED_PASSWORD") or "CodeHub@123"
    default_hash = hash_password(seed_password)
    now = _utc_now_iso()
    scrypt_supported = hasattr(hashlib, "scrypt")
    for user in users:
        existing = await auth_store.find_by_user_id(user["id"])
        needs_rehash = (
            existing is not None
            and not scrypt_supported
            and existing.get("passwordHash")
            and not str(existing.get("passwordHash")).startswith("pbkdf2:")
        )
        if not existing or needs_rehash:
            await auth_store.upsert_credential(
                {
                    "userId": user["id"],
                    "email": user["email"].lower(),
                    "passwordHash": default_hash,
                    "role": user["role"],
                    "emailVerified": True,
                    "updatedAt": now,
                }
            )
