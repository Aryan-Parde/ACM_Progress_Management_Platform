from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import JSONResponse

from ..dependencies import (
    AppState,
    AuthContext,
    get_current_auth,
    get_state,
    require_roles,
)
from ..models import CreateUserRequest, PatchUserRequest
from ..services import hash_password

router = APIRouter(prefix="/api/users", tags=["users"])


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


@router.get("")
async def list_users(
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=100),
    search: str = Query(""),
    role: Optional[str] = Query(None),
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    all_users = await state.repo.get_all_users()
    visible = all_users
    if auth.role == "mentor":
        visible = [
            u
            for u in all_users
            if u["id"] == auth.user_id or u.get("mentorId") == auth.user_id
        ]
    elif auth.role == "member":
        visible = [
            u
            for u in all_users
            if u["id"] == auth.user_id
            or u["id"] == auth.user.get("mentorId")
            or u.get("role") == "core"
        ]

    if role:
        visible = [u for u in visible if u.get("role") == role]
    if search.strip():
        q = search.strip().lower()
        visible = [
            u
            for u in visible
            if q in u.get("name", "").lower()
            or q in u.get("email", "").lower()
            or q in (u.get("rollNumber") or "").lower()
        ]

    start = (page - 1) * limit
    return {
        "items": visible[start : start + limit],
        "total": len(visible),
        "page": page,
        "limit": limit,
    }


@router.get("/{target_id}")
async def get_user(
    target_id: str,
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    user = await state.repo.get_user_by_id(target_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if (
        auth.role == "member"
        and auth.user_id != user["id"]
        and auth.user.get("mentorId") != user["id"]
    ):
        raise HTTPException(
            status_code=403, detail="Access denied to other member details"
        )
    if (
        auth.role == "mentor"
        and auth.user_id != user["id"]
        and user.get("mentorId") != auth.user_id
    ):
        raise HTTPException(
            status_code=403, detail="Cannot access another mentor’s member"
        )
    return {"user": user}


@router.post("")
async def create_user(
    body: CreateUserRequest,
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    existing = await state.repo.get_user_by_email(body.email)
    if existing:
        raise HTTPException(status_code=409, detail="Email is already registered")

    now = _utc_now_iso()
    today = now[:10]

    if body.role == "mentor":
        mentors = await state.repo.get_mentors()
        mentor_id = f"mentor-{str(len(mentors) + 1).zfill(3)}"
        mentor = {
            "id": mentor_id,
            "name": body.name,
            "email": body.email.lower(),
            "role": "mentor",
            "branch": body.branch,
            "academicYear": body.academicYear,
            "specialization": body.specialization or ["DSA", "Competitive Programming"],
            "maxCapacity": 15,
            "joinedAt": today,
            "status": "active" if body.password else "invited",
        }
        await state.repo.save_mentors(mentors + [mentor])
        invite_token = None
        if body.password:
            await state.auth_store.upsert_credential(
                {
                    "userId": mentor_id,
                    "email": mentor["email"],
                    "passwordHash": hash_password(body.password),
                    "role": "mentor",
                    "emailVerified": True,
                    "updatedAt": now,
                }
            )
        else:
            invite_token = await state.auth_store.create_invite(
                mentor_id, mentor["email"], "mentor"
            )
        await state.audit.log(
            auth.user, "users.create_mentor", "mentor", mentor_id, {"email": mentor["email"]}
        )
        return JSONResponse(
            status_code=201,
            content={"user": mentor, "inviteToken": invite_token},
        )

    if body.role == "core":
        cores = await state.repo.get_core_users()
        core_id = f"core-{str(len(cores) + 1).zfill(3)}"
        core = {
            "id": core_id,
            "name": body.name,
            "email": body.email.lower(),
            "role": "core",
            "title": "ACM Core Coordinator",
            "branch": body.branch,
            "academicYear": body.academicYear,
            "joinedAt": today,
            "status": "active",
        }
        await state.repo.save_core_users(cores + [core])
        await state.auth_store.upsert_credential(
            {
                "userId": core_id,
                "email": core["email"],
                "passwordHash": hash_password(body.password or "CodeHub@123"),
                "role": "core",
                "emailVerified": True,
                "updatedAt": now,
            }
        )
        await state.audit.log(auth.user, "users.create_core", "core", core_id)
        return JSONResponse(status_code=201, content={"user": core})

    members = await state.repo.get_members()
    member_id = f"member-{str(len(members) + 1).zfill(3)}-{os.urandom(2).hex()}"
    member = {
        "id": member_id,
        "name": body.name,
        "email": body.email.lower(),
        "rollNumber": body.rollNumber,
        "role": "member",
        "branch": body.branch,
        "academicYear": body.academicYear,
        "semester": body.semester or "Fall 2026",
        "mentorId": body.mentorId,
        "joinedAt": today,
        "platforms": {},
        "status": "active" if body.password else "invited",
        "emailVerified": bool(body.password),
    }
    await state.repo.save_member(member)

    invite_token = None
    if body.password:
        await state.auth_store.upsert_credential(
            {
                "userId": member_id,
                "email": member["email"],
                "passwordHash": hash_password(body.password),
                "role": "member",
                "emailVerified": True,
                "updatedAt": now,
            }
        )
    else:
        invite_token = await state.auth_store.create_invite(
            member_id, member["email"], "member"
        )

    if body.mentorId:
        await state.repo.assign_member_to_mentor(
            member_id,
            body.mentorId,
            auth.user_id,
            member["semester"],
            member["academicYear"],
            "Initial member onboarding",
        )

    await state.audit.log(
        auth.user,
        "users.create_member",
        "member",
        member_id,
        {"email": member["email"], "mentorId": body.mentorId},
    )
    return JSONResponse(
        status_code=201, content={"user": member, "inviteToken": invite_token}
    )


@router.post("/invite")
async def invite_user(
    body: CreateUserRequest,
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    existing = await state.repo.get_user_by_email(body.email)
    if existing:
        raise HTTPException(status_code=409, detail="User with this email already exists")

    members = await state.repo.get_members()
    member_id = f"member-{str(len(members) + 1).zfill(3)}-{os.urandom(2).hex()}"
    member = {
        "id": member_id,
        "name": body.name,
        "email": body.email.lower(),
        "rollNumber": body.rollNumber,
        "role": "member",
        "branch": body.branch,
        "academicYear": body.academicYear,
        "semester": body.semester or "Fall 2026",
        "mentorId": body.mentorId,
        "joinedAt": _utc_now_iso()[:10],
        "platforms": {},
        "status": "invited",
        "emailVerified": False,
    }
    await state.repo.save_member(member)
    invite_token = await state.auth_store.create_invite(
        member_id, member["email"], "member"
    )
    if body.mentorId:
        await state.repo.assign_member_to_mentor(
            member_id,
            body.mentorId,
            auth.user_id,
            member["semester"],
            member["academicYear"],
            "Invited onboarding",
        )
    await state.audit.log(
        auth.user, "users.invite", "member", member_id, {"email": member["email"]}
    )
    return JSONResponse(
        status_code=201, content={"user": member, "inviteToken": invite_token}
    )


@router.patch("/{target_id}")
async def patch_user(
    target_id: str,
    patch: PatchUserRequest,
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    patch_dict = patch.model_dump(exclude_none=True)
    member = await state.repo.get_member_by_id(target_id)
    if member:
        updated = {**member, **patch_dict}
        await state.repo.save_member(updated)
        await state.audit.log(
            auth.user, "users.update", "member", member["id"], patch_dict
        )
        return {"user": updated}

    mentors = await state.repo.get_mentors()
    idx = next((i for i, m in enumerate(mentors) if m["id"] == target_id), -1)
    if idx >= 0:
        updated = {**mentors[idx], **patch_dict}
        copy = list(mentors)
        copy[idx] = updated
        await state.repo.save_mentors(copy)
        await state.audit.log(
            auth.user, "users.update_mentor", "mentor", updated["id"], patch_dict
        )
        return {"user": updated}

    raise HTTPException(status_code=404, detail="User not found")


@router.post("/{target_id}/promote")
async def promote_member(
    target_id: str,
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    member = await state.repo.get_member_by_id(target_id)
    if not member:
        raise HTTPException(status_code=404, detail="Member not found for promotion")

    mentors = await state.repo.get_mentors()
    mentor_id = f"mentor-{str(len(mentors) + 1).zfill(3)}"
    new_mentor = {
        "id": mentor_id,
        "name": member["name"],
        "email": member["email"],
        "role": "mentor",
        "branch": member["branch"],
        "academicYear": member["academicYear"],
        "specialization": ["DSA", "Competitive Programming"],
        "maxCapacity": 15,
        "joinedAt": member["joinedAt"],
        "status": "active",
    }
    await state.repo.save_mentors(mentors + [new_mentor])
    await state.repo.save_member({**member, "status": "inactive"})

    cred = await state.auth_store.find_by_user_id(member["id"])
    if cred:
        await state.auth_store.upsert_credential(
            {
                **cred,
                "userId": mentor_id,
                "role": "mentor",
                "updatedAt": _utc_now_iso(),
            }
        )

    await state.audit.log(
        auth.user,
        "users.promote_to_mentor",
        "member",
        member["id"],
        {"newMentorId": mentor_id},
    )
    return {"mentor": new_mentor}


@router.post("/{target_id}/deactivate")
async def deactivate_member(
    target_id: str,
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    member = await state.repo.get_member_by_id(target_id)
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    updated = {**member, "status": "inactive"}
    await state.repo.save_member(updated)
    await state.audit.log(auth.user, "users.deactivate", "member", member["id"])
    return {"user": updated}


@router.post("/{target_id}/activate")
async def activate_member(
    target_id: str,
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    member = await state.repo.get_member_by_id(target_id)
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    updated = {**member, "status": "active"}
    await state.repo.save_member(updated)
    await state.audit.log(auth.user, "users.activate", "member", member["id"])
    return {"user": updated}
