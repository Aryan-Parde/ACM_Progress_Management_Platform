from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Optional

from ..storage import WriteQueue


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(val: str) -> bytes:
    pad = "=" * (-len(val) % 4)
    return base64.urlsafe_b64decode(val + pad)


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


class AuthStore:
    """Isolated authentication credential store outside acm-codehub-data."""

    def __init__(self, auth_store_dir: str, jwt_secret: str) -> None:
        self.file_path = Path(auth_store_dir) / "credentials.json"
        self.jwt_secret = jwt_secret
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
        tmp.replace(self.file_path)

    async def find_by_email(self, email: str) -> Optional[Dict[str, Any]]:
        data = self._load()
        target = email.strip().lower()
        for c in data["credentials"]:
            if c["email"].lower() == target:
                return c
        return None

    async def find_by_user_id(self, user_id: str) -> Optional[Dict[str, Any]]:
        data = self._load()
        for c in data["credentials"]:
            if c["userId"] == user_id:
                return c
        return None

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
            if exp and time.time() > datetime.fromisoformat(exp.replace("Z", "+00:00")).timestamp():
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

    async def reset_password(self, token: str, new_password: str) -> bool:
        async def _task() -> bool:
            data = self._load()
            rec = next(
                (c for c in data["credentials"] if c.get("resetToken") == token),
                None,
            )
            if not rec:
                return False
            exp = rec.get("resetExpiresAt")
            if exp and time.time() > datetime.fromisoformat(exp.replace("Z", "+00:00")).timestamp():
                return False
            rec["passwordHash"] = hash_password(new_password)
            rec.pop("resetToken", None)
            rec.pop("resetExpiresAt", None)
            rec["updatedAt"] = _utc_now_iso()
            self._save(data)
            return True

        return await self.write_queue.enqueue("auth-store", _task)

    def sign_token(
        self, payload: Dict[str, Any], ttl_seconds: int = 86400 * 7
    ) -> str:
        full = {
            **payload,
            "jti": str(uuid.uuid4()),
            "exp": int(time.time()) + ttl_seconds,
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
        sig = _b64url_encode(sig_bytes)
        return f"{header_b64}.{body_b64}.{sig}"

    async def verify_token(self, token: str) -> Optional[Dict[str, Any]]:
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
        data = self._load()
        if payload.get("jti") in data.get("revokedTokens", []):
            return None
        return payload

    async def revoke_token(self, jti: str) -> None:
        async def _task() -> None:
            data = self._load()
            revoked = data.setdefault("revokedTokens", [])
            if jti not in revoked:
                revoked.append(jti)
                if len(revoked) > 500:
                    data["revokedTokens"] = revoked[-500:]
                self._save(data)

        await self.write_queue.enqueue("auth-store", _task)


async def ensure_seed_auth_credentials(repo: Any, auth_store: AuthStore) -> None:
    users = await repo.get_all_users()
    default_hash = hash_password("CodeHub@123")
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
