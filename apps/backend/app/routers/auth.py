from __future__ import annotations

import asyncio
import time
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException

from ..dependencies import (
    MAIN_ADMIN_EMAIL,
    AppState,
    AuthContext,
    get_current_auth,
    get_state,
    is_main_admin,
)
from ..models import (
    AcceptInviteRequest,
    ForgotPasswordRequest,
    LoginRequest,
    ResetPasswordRequest,
    UpdateOwnProfileRequest,
    is_pending_email,
)
from ..services import hash_password, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


async def _update_user_record(
    state: AppState, user_id: str, updates: Dict[str, Any]
) -> Optional[Dict[str, Any]]:
    updated_primary: Optional[Dict[str, Any]] = None

    member = await state.repo.get_member_by_id(user_id)
    if member:
        updated_primary = {**member, **updates}
        await state.repo.save_member(updated_primary)

    mentors = await state.repo.get_mentors()
    idx = next((i for i, m in enumerate(mentors) if m["id"] == user_id), -1)
    if idx >= 0:
        updated = {**mentors[idx], **updates}
        copy = list(mentors)
        copy[idx] = updated
        await state.repo.save_mentors(copy)
        updated_primary = updated

    cores = await state.repo.get_core_users()
    idx = next((i for i, c in enumerate(cores) if c["id"] == user_id), -1)
    if idx >= 0:
        updated = {**cores[idx], **updates}
        copy = list(cores)
        copy[idx] = updated
        await state.repo.save_core_users(copy)
        updated_primary = updated

    return updated_primary


@router.post("/login")
async def login(body: LoginRequest, state: AppState = Depends(get_state)):
    cred = await state.auth_store.find_by_email(body.email)
    if (
        not cred
        or not cred.get("passwordHash")
        or not await asyncio.to_thread(verify_password, body.password, cred["passwordHash"])
    ):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    user = await state.repo.get_user_by_id(cred["userId"])
    if not user or user.get("status") == "inactive":
        raise HTTPException(status_code=403, detail="Account is inactive")

    token = state.auth_store.sign_token(
        {"sub": user["id"], "email": user["email"], "role": user["role"]}
    )
    await state.audit.log(user, "auth.login", "user", user["id"])
    return {
        "token": token,
        "user": user,
        "isMainAdmin": is_main_admin(user),
        "mustChangePassword": bool(user.get("mustChangePassword", False)),
        "needsEmail": is_pending_email(user.get("email")),
        "needsEnrollmentId": not bool(user.get("enrollmentId")),
    }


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
    return {
        "user": auth.user,
        "isMainAdmin": is_main_admin(auth.user),
        "needsEmail": is_pending_email(auth.user.get("email")),
        "needsEnrollmentId": not bool(auth.user.get("enrollmentId")),
    }


@router.post("/register-invite")
async def register_invite(
    body: AcceptInviteRequest, state: AppState = Depends(get_state)
):
    invite_cred = await state.auth_store.find_by_invite_token(body.inviteToken)
    if not invite_cred:
        raise HTTPException(status_code=400, detail="Invalid or expired invite token")

    target_user_id = invite_cred["userId"]
    if body.email:
        if body.email.strip().lower() == MAIN_ADMIN_EMAIL:
            existing_target = await state.repo.get_user_by_id(target_user_id)
            if not existing_target or existing_target.get("role") != "core":
                raise HTTPException(
                    status_code=403, detail="This email address is reserved"
                )
        existing_user = await state.repo.get_user_by_email(body.email)
        existing_cred = await state.auth_store.find_by_email(body.email)
        if (existing_user and existing_user["id"] != target_user_id) or (
            existing_cred and existing_cred["userId"] != target_user_id
        ):
            raise HTTPException(
                status_code=409,
                detail="Email is already registered to another user",
            )
    if body.enrollmentId and await state.repo.is_enrollment_id_taken(
        body.enrollmentId, exclude_user_id=target_user_id
    ):
        raise HTTPException(
            status_code=409,
            detail="Enrollment ID is already registered to another user",
        )

    cred = await state.auth_store.accept_invite(body.inviteToken, body.password)
    if not cred:
        raise HTTPException(status_code=400, detail="Invalid or expired invite token")

    invite_updates: Dict[str, Any] = {
        "status": "active",
        "emailVerified": True,
        "mustChangePassword": False,
    }
    if body.name:
        invite_updates["name"] = body.name
    if body.email:
        await state.auth_store.upsert_credential(
            {
                **cred,
                "email": body.email,
                "updatedAt": _utc_now_iso(),
            }
        )
        invite_updates["email"] = body.email
    if body.enrollmentId:
        invite_updates["enrollmentId"] = body.enrollmentId
    if body.year:
        invite_updates["year"] = body.year
    user = await _update_user_record(state, cred["userId"], invite_updates)
    if not user:
        raise HTTPException(status_code=404, detail="User profile not found")
    await state.leaderboard_service.invalidate()

    token = state.auth_store.sign_token(
        {"sub": user["id"], "email": user.get("email") or "", "role": user["role"]}
    )
    await state.audit.log(user, "auth.invite_accepted", "user", user["id"])
    return {
        "token": token,
        "user": user,
        "isMainAdmin": is_main_admin(user),
        "needsEmail": is_pending_email(user.get("email")),
        "needsEnrollmentId": not bool(user.get("enrollmentId")),
    }


@router.post("/forgot-password")
async def forgot_password(
    body: ForgotPasswordRequest, state: AppState = Depends(get_state)
):
    reset_token = await state.auth_store.create_password_reset(body.email)
    user = await state.repo.get_user_by_email(body.email)
    if user and user.get("status") != "inactive":
        cores = await state.repo.get_core_users()
        for core_user in cores:
            if core_user.get("status") != "inactive":
                await state.repo.create_notification(
                    {
                        "recipientId": core_user["id"],
                        "type": "password_reset_request",
                        "title": "Password Reset Requested",
                        "message": f"{user['name']} ({user['email']}) requested a password reset.",
                    }
                )
    resp = {
        "ok": True,
        "message": "If the email exists, a recovery request has been recorded. Contact ACM Core for a temporary password.",
    }
    if state.config.node_env != "production" and reset_token:
        resp["devResetToken"] = reset_token
    return resp


@router.post("/reset-password")
async def reset_password(
    body: ResetPasswordRequest, state: AppState = Depends(get_state)
):
    user_id = await state.auth_store.reset_password_with_user(
        body.token, body.password
    )
    if not user_id:
        raise HTTPException(status_code=400, detail="Invalid or expired reset token")
    await _update_user_record(
        state, user_id, {"mustChangePassword": False, "tokenValidAfter": time.time()}
    )
    return {"ok": True}


@router.patch("/profile")
async def update_own_profile(
    body: UpdateOwnProfileRequest,
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    user = auth.user
    updates: Dict[str, Any] = {}
    cred_updates: Dict[str, Any] = {}

    if body.newPassword:
        cred = await state.auth_store.find_by_user_id(user["id"])
        if (
            not cred
            or not body.currentPassword
            or not await asyncio.to_thread(
                verify_password, body.currentPassword, cred["passwordHash"]
            )
        ):
            raise HTTPException(status_code=400, detail="Current password is incorrect")
        cred_updates["passwordHash"] = await asyncio.to_thread(
            hash_password, body.newPassword
        )
        updates["mustChangePassword"] = False
        updates["tokenValidAfter"] = time.time()

    if body.email:
        desired_email = body.email.strip().lower()
        current_email = (user.get("email") or "").strip().lower()
        if desired_email != current_email:
            if not is_pending_email(current_email) and not is_main_admin(user):
                raise HTTPException(
                    status_code=403,
                    detail="Contact ACM Core to change your registered email address",
                )
            if desired_email == MAIN_ADMIN_EMAIL and not is_main_admin(user):
                raise HTTPException(
                    status_code=403, detail="This email address is reserved"
                )
            existing_user = await state.repo.get_user_by_email(desired_email)
            existing_cred = await state.auth_store.find_by_email(desired_email)
            if (existing_user and existing_user["id"] != user["id"]) or (
                existing_cred and existing_cred["userId"] != user["id"]
            ):
                raise HTTPException(
                    status_code=409,
                    detail="Email is already registered to another user",
                )
            cred_updates["email"] = desired_email
            updates["email"] = desired_email
            updates["emailVerified"] = is_main_admin(user)

    if cred_updates:
        cred = await state.auth_store.find_by_user_id(user["id"])
        if not cred:
            raise HTTPException(status_code=404, detail="User credential record not found")
        await state.auth_store.upsert_credential(
            {
                **cred,
                **cred_updates,
                "updatedAt": _utc_now_iso(),
            }
        )

    if body.name:
        updates["name"] = body.name
    if body.branch:
        updates["branch"] = body.branch
    if body.academicYear and body.academicYear != user.get("academicYear"):
        if user.get("role") != "core" and user.get("academicYear"):
            raise HTTPException(
                status_code=403,
                detail="Only ACM Core can change academic year after onboarding",
            )
        updates["academicYear"] = body.academicYear
    if body.year and body.year != user.get("year"):
        if user.get("role") != "core" and user.get("year"):
            raise HTTPException(
                status_code=403,
                detail="Only ACM Core can change study year after onboarding",
            )
        updates["year"] = body.year
    if body.enrollmentId:
        if await state.repo.is_enrollment_id_taken(
            body.enrollmentId, exclude_user_id=user["id"]
        ):
            raise HTTPException(
                status_code=409,
                detail="Enrollment ID is already registered to another user",
            )
        updates["enrollmentId"] = body.enrollmentId
    if body.avatarUrl is not None:
        updates["avatarUrl"] = body.avatarUrl

    if updates:
        updated = await _update_user_record(state, user["id"], updates)
        if any(k in updates for k in ("name", "branch", "academicYear", "year")):
            await state.leaderboard_service.invalidate()
        if updated:
            return {"user": updated}

    return {"user": user}
