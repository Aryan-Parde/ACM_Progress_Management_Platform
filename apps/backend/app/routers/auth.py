from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException

from ..dependencies import AppState, AuthContext, get_current_auth, get_state
from ..models import (
    AcceptInviteRequest,
    ForgotPasswordRequest,
    LoginRequest,
    ResetPasswordRequest,
    UpdateOwnProfileRequest,
)
from ..services import hash_password, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


@router.post("/login")
async def login(body: LoginRequest, state: AppState = Depends(get_state)):
    cred = await state.auth_store.find_by_email(body.email)
    if (
        not cred
        or not cred.get("passwordHash")
        or not verify_password(body.password, cred["passwordHash"])
    ):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    user = await state.repo.get_user_by_id(cred["userId"])
    if not user or user.get("status") == "inactive":
        raise HTTPException(status_code=403, detail="Account is inactive")

    token = state.auth_store.sign_token(
        {"sub": user["id"], "email": user["email"], "role": user["role"]}
    )
    await state.audit.log(user, "auth.login", "user", user["id"])
    return {"token": token, "user": user}


@router.post("/logout")
async def logout(
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    await state.auth_store.revoke_token(auth.jti)
    await state.audit.log(auth.user, "auth.logout", "user", auth.user_id)
    return {"ok": True}


@router.get("/me")
async def get_me(auth: AuthContext = Depends(get_current_auth)):
    return {"user": auth.user}


@router.post("/register-invite")
async def register_invite(
    body: AcceptInviteRequest, state: AppState = Depends(get_state)
):
    cred = await state.auth_store.accept_invite(body.inviteToken, body.password)
    if not cred:
        raise HTTPException(status_code=400, detail="Invalid or expired invite token")

    member = await state.repo.get_member_by_id(cred["userId"])
    if member:
        await state.repo.save_member(
            {
                **member,
                "name": body.name or member["name"],
                "status": "active",
                "emailVerified": True,
            }
        )

    user = await state.repo.get_user_by_id(cred["userId"])
    if not user:
        raise HTTPException(status_code=404, detail="User profile not found")

    token = state.auth_store.sign_token(
        {"sub": user["id"], "email": user["email"], "role": user["role"]}
    )
    await state.audit.log(user, "auth.invite_accepted", "user", user["id"])
    return {"token": token, "user": user}


@router.post("/forgot-password")
async def forgot_password(
    body: ForgotPasswordRequest, state: AppState = Depends(get_state)
):
    reset_token = await state.auth_store.create_password_reset(body.email)
    resp = {
        "ok": True,
        "message": "If the email exists, a recovery token has been issued.",
    }
    if state.config.node_env != "production" and reset_token:
        resp["devResetToken"] = reset_token
    return resp


@router.post("/reset-password")
async def reset_password(
    body: ResetPasswordRequest, state: AppState = Depends(get_state)
):
    ok = await state.auth_store.reset_password(body.token, body.password)
    if not ok:
        raise HTTPException(status_code=400, detail="Invalid or expired reset token")
    return {"ok": True}


@router.patch("/profile")
async def update_own_profile(
    body: UpdateOwnProfileRequest,
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    user = auth.user
    if body.newPassword:
        cred = await state.auth_store.find_by_user_id(user["id"])
        if (
            not cred
            or not body.currentPassword
            or not verify_password(body.currentPassword, cred["passwordHash"])
        ):
            raise HTTPException(status_code=400, detail="Current password is incorrect")
        await state.auth_store.upsert_credential(
            {
                **cred,
                "passwordHash": hash_password(body.newPassword),
                "updatedAt": _utc_now_iso(),
            }
        )

    if user.get("role") == "member":
        current = await state.repo.get_member_by_id(user["id"])
        if current:
            updated = {
                **current,
                "name": body.name or current["name"],
                "branch": body.branch or current["branch"],
                "academicYear": body.academicYear or current["academicYear"],
                "avatarUrl": (
                    body.avatarUrl
                    if body.avatarUrl is not None
                    else current.get("avatarUrl")
                ),
            }
            await state.repo.save_member(updated)
            return {"user": updated}

    return {"user": user}
