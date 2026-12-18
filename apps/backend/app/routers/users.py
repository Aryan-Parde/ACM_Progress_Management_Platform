from __future__ import annotations

import asyncio
import os
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import JSONResponse

from ..dependencies import (
    AppState,
    AuthContext,
    get_current_auth,
    get_state,
    is_main_admin,
    require_roles,
)
from ..models import (
    CoreResetPasswordRequest,
    CreateUserRequest,
    DemoteCoreRequest,
    PatchUserRequest,
    is_pending_email,
    make_pending_email,
)
from ..services import generate_temp_password, hash_password

router = APIRouter(prefix="/api/users", tags=["users"])


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _resolve_membership_type(
    explicit: Optional[str], mentor_id: Optional[str]
) -> str:
    if explicit in ("official", "unofficial"):
        return explicit
    return "official" if mentor_id else "unofficial"


def _next_sequential_id(prefix: str, records: list[Dict[str, Any]]) -> str:
    max_num = 0
    for rec in records:
        raw_id = str(rec.get("id") or "")
        if raw_id.startswith(f"{prefix}-"):
            tail = raw_id[len(prefix) + 1 :].split("-", 1)[0]
            if tail.isdigit():
                max_num = max(max_num, int(tail))
    return f"{prefix}-{str(max_num + 1).zfill(3)}"


async def _update_any_user(
    state: AppState, target_id: str, updates: Dict[str, Any]
) -> Optional[Dict[str, Any]]:
    updated_primary: Optional[Dict[str, Any]] = None

    member = await state.repo.get_member_by_id(target_id)
    if member:
        updated_primary = {**member, **updates}
        await state.repo.save_member(updated_primary)

    mentors = await state.repo.get_mentors()
    idx = next((i for i, m in enumerate(mentors) if m["id"] == target_id), -1)
    if idx >= 0:
        updated = {**mentors[idx], **updates}
        copy = list(mentors)
        copy[idx] = updated
        await state.repo.save_mentors(copy)
        updated_primary = updated

    cores = await state.repo.get_core_users()
    idx = next((i for i, c in enumerate(cores) if c["id"] == target_id), -1)
    if idx >= 0:
        updated = {**cores[idx], **updates}
        copy = list(cores)
        copy[idx] = updated
        await state.repo.save_core_users(copy)
        updated_primary = updated

    return updated_primary


@router.get("")
async def list_users(
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=500),
    search: str = Query(""),
    role: Optional[str] = Query(None),
    membershipType: Optional[str] = Query(None),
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
    if membershipType:
        visible = [
            u
            for u in visible
            if u.get("role") == "member"
            and _resolve_membership_type(u.get("membershipType"), u.get("mentorId"))
            == membershipType
        ]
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
            status_code=403, detail="Cannot access another mentorâ€™s member"
        )
    return {"user": user}


@router.post("")
async def create_user(
    body: CreateUserRequest,
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    if body.password and not body.email:
        raise HTTPException(
            status_code=400,
            detail="Email is required when creating a user with a temporary password",
        )
    if body.email:
        existing = await state.repo.get_user_by_email(body.email)
        existing_cred = await state.auth_store.find_by_email(body.email)
        if existing or existing_cred:
            raise HTTPException(status_code=409, detail="Email is already registered")
    if body.enrollmentId and await state.repo.is_enrollment_id_taken(body.enrollmentId):
        raise HTTPException(status_code=409, detail="Enrollment ID is already registered")
    if body.mentorId:
        mentors = await state.repo.get_mentors()
        if not any(m["id"] == body.mentorId and m.get("status", "active") == "active" for m in mentors):
            raise HTTPException(status_code=400, detail="Assigned mentor not found or inactive")

    normalized_email = body.email.lower() if body.email else ""
    now = _utc_now_iso()
    today = now[:10]

    if body.role == "mentor":
        mentors = await state.repo.get_mentors()
        mentor_id = _next_sequential_id("mentor", mentors)
        mentor = {
            "id": mentor_id,
            "name": body.name,
            "email": normalized_email,
            "enrollmentId": body.enrollmentId,
            "role": "mentor",
            "branch": body.branch,
            "academicYear": body.academicYear,
            "year": body.year,
            "specialization": body.specialization or ["DSA", "Competitive Programming"],
            "maxCapacity": 15,
            "joinedAt": today,
            "platforms": {},
            "status": "active" if body.password else "invited",
            "emailVerified": bool(body.password),
            "mustChangePassword": bool(body.password),
        }
        await state.repo.save_mentors(mentors + [mentor])
        invite_token = None
        if body.password:
            await state.auth_store.upsert_credential(
                {
                    "userId": mentor_id,
                    "email": normalized_email,
                    "passwordHash": await asyncio.to_thread(hash_password, body.password),
                    "role": "mentor",
                    "emailVerified": True,
                    "updatedAt": now,
                }
            )
        else:
            invite_token = await state.auth_store.create_invite(
                mentor_id,
                normalized_email or make_pending_email(mentor_id),
                "mentor",
            )
        await state.leaderboard_service.invalidate()
        await state.audit.log(
            auth.user, "users.create_mentor", "mentor", mentor_id, {"email": normalized_email}
        )
        return JSONResponse(
            status_code=201,
            content={"user": mentor, "inviteToken": invite_token},
        )

    if body.role == "core":
        cores = await state.repo.get_core_users()
        core_id = _next_sequential_id("core", cores)
        core = {
            "id": core_id,
            "name": body.name,
            "email": normalized_email,
            "enrollmentId": body.enrollmentId,
            "role": "core",
            "title": body.title or "ACM Core Coordinator",
            "branch": body.branch,
            "academicYear": body.academicYear,
            "year": body.year,
            "joinedAt": today,
            "platforms": {},
            "status": "active" if body.password else "invited",
            "emailVerified": bool(body.password),
            "mustChangePassword": bool(body.password),
        }
        await state.repo.save_core_users(cores + [core])
        invite_token = None
        if body.password:
            await state.auth_store.upsert_credential(
                {
                    "userId": core_id,
                    "email": normalized_email,
                    "passwordHash": await asyncio.to_thread(hash_password, body.password),
                    "role": "core",
                    "emailVerified": True,
                    "updatedAt": now,
                }
            )
        else:
            invite_token = await state.auth_store.create_invite(
                core_id,
                normalized_email or make_pending_email(core_id),
                "core",
            )
        await state.leaderboard_service.invalidate()
        await state.audit.log(auth.user, "users.create_core", "core", core_id)
        return JSONResponse(
            status_code=201, content={"user": core, "inviteToken": invite_token}
        )

    if body.mentorId:
        mentors = await state.repo.get_mentors()
        if not any(m["id"] == body.mentorId and m.get("status", "active") == "active" for m in mentors):
            raise HTTPException(status_code=400, detail="Assigned mentor not found or inactive")
    members = await state.repo.get_members()
    member_id = f"member-{str(len(members) + 1).zfill(3)}-{os.urandom(2).hex()}"
    member = {
        "id": member_id,
        "name": body.name,
        "email": normalized_email,
        "rollNumber": body.rollNumber,
        "enrollmentId": body.enrollmentId,
        "role": "member",
        "membershipType": _resolve_membership_type(body.membershipType, body.mentorId),
        "branch": body.branch,
        "academicYear": body.academicYear,
        "year": body.year,
        "semester": body.semester or "Fall 2026",
        "mentorId": body.mentorId,
        "joinedAt": today,
        "platforms": {},
        "status": "active" if body.password else "invited",
        "emailVerified": bool(body.password),
        "mustChangePassword": bool(body.password),
    }
    await state.repo.save_member(member)

    invite_token = None
    if body.password:
        await state.auth_store.upsert_credential(
            {
                "userId": member_id,
                "email": member["email"],
                "passwordHash": await asyncio.to_thread(hash_password, body.password),
                "role": "member",
                "emailVerified": True,
                "updatedAt": now,
            }
        )
    else:
        invite_token = await state.auth_store.create_invite(
            member_id,
            normalized_email or make_pending_email(member_id),
            "member",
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

    if body.password:
        await state.leaderboard_service.invalidate()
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
    if body.email:
        existing = await state.repo.get_user_by_email(body.email)
        existing_cred = await state.auth_store.find_by_email(body.email)
        if existing or existing_cred:
            raise HTTPException(status_code=409, detail="User with this email already exists")
    if body.enrollmentId and await state.repo.is_enrollment_id_taken(body.enrollmentId):
        raise HTTPException(status_code=409, detail="Enrollment ID is already registered")
    if body.mentorId:
        mentors = await state.repo.get_mentors()
        if not any(m["id"] == body.mentorId and m.get("status", "active") == "active" for m in mentors):
            raise HTTPException(status_code=400, detail="Assigned mentor not found or inactive")

    normalized_email = body.email.lower() if body.email else ""
    members = await state.repo.get_members()
    member_id = f"member-{str(len(members) + 1).zfill(3)}-{os.urandom(2).hex()}"
    member = {
        "id": member_id,
        "name": body.name,
        "email": normalized_email,
        "rollNumber": body.rollNumber,
        "enrollmentId": body.enrollmentId,
        "role": "member",
        "membershipType": _resolve_membership_type(body.membershipType, body.mentorId),
        "branch": body.branch,
        "academicYear": body.academicYear,
        "year": body.year,
        "semester": body.semester or "Fall 2026",
        "mentorId": body.mentorId,
        "joinedAt": _utc_now_iso()[:10],
        "platforms": {},
        "status": "invited",
        "emailVerified": False,
    }
    await state.repo.save_member(member)
    invite_token = await state.auth_store.create_invite(
        member_id,
        normalized_email or make_pending_email(member_id),
        "member",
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
    await state.leaderboard_service.invalidate()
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
    target_existing = await state.repo.get_user_by_id(target_id)
    if target_existing and is_main_admin(target_existing) and not is_main_admin(auth.user):
        raise HTTPException(
            status_code=403,
            detail="Only the main ACM administrator account can modify itself",
        )
    if patch_dict.get("status") == "inactive":
        if target_id == auth.user_id:
            raise HTTPException(status_code=400, detail="Cannot deactivate your own account")
        cores_check = await state.repo.get_core_users()
        active_cores_check = [c for c in cores_check if c.get("status", "active") == "active"]
        if (
            any(c["id"] == target_id and c.get("status", "active") == "active" for c in cores_check)
            and len(active_cores_check) <= 1
        ):
            raise HTTPException(
                status_code=400, detail="Cannot deactivate the last active ACM Core member"
            )
    if patch.enrollmentId and await state.repo.is_enrollment_id_taken(
        patch.enrollmentId, exclude_user_id=target_id
    ):
        raise HTTPException(status_code=409, detail="Enrollment ID is already registered")
    member = await state.repo.get_member_by_id(target_id)
    if member:
        updated = {**member, **patch_dict}
        await state.repo.save_member(updated)
        if any(k in patch_dict for k in ("name", "branch", "academicYear", "year", "status")):
            await state.leaderboard_service.invalidate()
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
        await state.leaderboard_service.invalidate()
        await state.audit.log(
            auth.user, "users.update_mentor", "mentor", updated["id"], patch_dict
        )
        return {"user": updated}

    cores = await state.repo.get_core_users()
    idx = next((i for i, c in enumerate(cores) if c["id"] == target_id), -1)
    if idx >= 0:
        updated = {**cores[idx], **patch_dict}
        copy = list(cores)
        copy[idx] = updated
        await state.repo.save_core_users(copy)
        await state.leaderboard_service.invalidate()
        await state.audit.log(
            auth.user, "users.update_core", "core", updated["id"], patch_dict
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
    if member.get("status") == "invited":
        raise HTTPException(
            status_code=400, detail="Member must accept their invite before promotion"
        )

    mentors = await state.repo.get_mentors()
    member_email = (member.get("email") or "").strip().lower()
    existing_mentor = next(
        (
            m
            for m in mentors
            if m["id"] == member["id"]
            or (member_email and (m.get("email") or "").strip().lower() == member_email)
        ),
        None,
    )
    if existing_mentor and existing_mentor.get("status") == "active":
        raise HTTPException(status_code=409, detail="User is already an active mentor")

    mentor_id = existing_mentor["id"] if existing_mentor else member["id"]
    new_mentor = {
        "id": mentor_id,
        "name": member["name"],
        "email": member["email"],
        "enrollmentId": member.get("enrollmentId"),
        "role": "mentor",
        "branch": member["branch"],
        "academicYear": member["academicYear"],
        "year": member.get("year"),
        "specialization": (
            existing_mentor.get("specialization")
            if existing_mentor
            else ["DSA", "Competitive Programming"]
        ),
        "maxCapacity": existing_mentor.get("maxCapacity", 15) if existing_mentor else 15,
        "joinedAt": member["joinedAt"],
        "status": "active",
        "tokenValidAfter": time.time(),
    }
    if existing_mentor:
        updated_mentors = [
            new_mentor if m["id"] == existing_mentor["id"] else m for m in mentors
        ]
    else:
        updated_mentors = mentors + [new_mentor]

    await state.repo.save_mentors(updated_mentors)
    await state.repo.save_member(
        {
            **member,
            "role": "mentor",
            "alsoMember": True,
            "status": "active",
            "tokenValidAfter": time.time(),
        }
    )

    cred = await state.auth_store.find_by_user_id(
        member["id"]
    ) or await state.auth_store.find_by_email(member["email"])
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
    promote_entry = {
        "id": f"assign-{uuid.uuid4().hex[:8]}",
        "memberId": member["id"],
        "previousMentorId": member.get("mentorId"),
        "newMentorId": mentor_id,
        "changedAt": _utc_now_iso(),
        "changedBy": auth.user_id,
        "semester": member.get("semester", "Current"),
        "academicYear": member.get("academicYear", ""),
        "reason": "Promoted from Member to Mentor",
    }
    await state.repo.storage.update_json(
        "assignments/history.json",
        lambda curr: (curr or []) + [promote_entry],
        f"chore(assignments): log promotion of {member['id']}",
    )
    await state.leaderboard_service.invalidate()
    return {"mentor": new_mentor}


@router.post("/{target_id}/demote")
async def demote_mentor(
    target_id: str,
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    mentors = await state.repo.get_mentors()
    target_mentor = next((m for m in mentors if m["id"] == target_id), None)
    if not target_mentor:
        raise HTTPException(status_code=404, detail="Mentor not found for demotion")

    await state.repo.save_mentors([m for m in mentors if m["id"] != target_id])

    # Unassign any members currently assigned to this mentor
    all_members = await state.repo.get_members()
    unassigned_members = [m for m in all_members if m.get("mentorId") == target_id]
    for m in unassigned_members:
        await state.repo.save_member({**m, "mentorId": None})

    def _clear_mentor_assignments(curr):
        items = curr or []
        return [
            {**a, "mentorId": None, "active": False}
            if a.get("mentorId") == target_id
            else a
            for a in items
        ]

    await state.repo.storage.update_json(
        "assignments/current.json",
        _clear_mentor_assignments,
        f"chore(assignments): unassign mentees of demoted mentor {target_id}",
    )

    # Remove from POTD rotation order if present
    rotation = await state.repo.get_potd_rotation()
    if target_id in (rotation.get("mentorOrder") or []):
        next_order = [mid for mid in rotation["mentorOrder"] if mid != target_id]
        await state.repo.save_potd_rotation({**rotation, "mentorOrder": next_order})

    # Reactivate or create member record
    existing_member = await state.repo.get_member_by_id(target_id)
    mentor_email = (target_mentor.get("email") or "").strip().lower()
    if not existing_member and mentor_email:
        existing_member = next(
            (
                m
                for m in all_members
                if (m.get("email") or "").strip().lower() == mentor_email
            ),
            None,
        )

    if existing_member:
        demoted_member = {
            **existing_member,
            "enrollmentId": existing_member.get("enrollmentId")
            or target_mentor.get("enrollmentId"),
            "role": "member",
            "alsoMember": False,
            "status": "active",
        }
    else:
        demoted_member = {
            "id": target_id,
            "name": target_mentor["name"],
            "email": target_mentor["email"],
            "enrollmentId": target_mentor.get("enrollmentId"),
            "role": "member",
            "branch": target_mentor.get("branch", "CSE"),
            "academicYear": target_mentor.get("academicYear", "2nd Year"),
            "year": target_mentor.get("year"),
            "joinedAt": target_mentor.get("joinedAt", _utc_now_iso()[:10]),
            "platforms": {},
            "mentorId": None,
            "status": "active",
            "emailVerified": True,
        }

    await state.repo.save_member(demoted_member)

    cred = await state.auth_store.find_by_user_id(
        target_id
    ) or await state.auth_store.find_by_email(target_mentor["email"])
    if cred:
        await state.auth_store.upsert_credential(
            {
                **cred,
                "userId": demoted_member["id"],
                "role": "member",
                "updatedAt": _utc_now_iso(),
            }
        )

    await state.audit.log(
        auth.user,
        "users.demote_to_member",
        "mentor",
        target_id,
        {"memberId": demoted_member["id"]},
    )
    now_iso = _utc_now_iso()
    demote_entries = [
        {
            "id": f"assign-{uuid.uuid4().hex[:8]}",
            "memberId": demoted_member["id"],
            "previousMentorId": target_id,
            "newMentorId": "unassigned",
            "changedAt": now_iso,
            "changedBy": auth.user_id,
            "semester": demoted_member.get("semester", "Current"),
            "academicYear": demoted_member.get("academicYear", ""),
            "reason": "Demoted from Mentor to Member",
        }
    ] + [
        {
            "id": f"assign-{uuid.uuid4().hex[:8]}",
            "memberId": m["id"],
            "previousMentorId": target_id,
            "newMentorId": "unassigned",
            "changedAt": now_iso,
            "changedBy": auth.user_id,
            "semester": m.get("semester", "Current"),
            "academicYear": m.get("academicYear", ""),
            "reason": f"Mentor {target_mentor['name']} demoted to Member",
        }
        for m in unassigned_members
    ]
    await state.repo.storage.update_json(
        "assignments/history.json",
        lambda curr: (curr or []) + demote_entries,
        f"chore(assignments): log demotion of {target_id}",
    )
    await state.leaderboard_service.invalidate()
    return {"member": demoted_member}


@router.post("/{target_id}/promote-core")
async def promote_to_core(
    target_id: str,
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    target_user = await state.repo.get_user_by_id(target_id)
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found for Core promotion")
    if target_user.get("status") == "invited":
        raise HTTPException(
            status_code=400, detail="User must accept their invite before Core promotion"
        )

    cores = await state.repo.get_core_users()
    target_email = (target_user.get("email") or "").strip().lower()
    existing_core = next(
        (
            c
            for c in cores
            if c["id"] == target_user["id"]
            or (target_email and (c.get("email") or "").strip().lower() == target_email)
        ),
        None,
    )
    if existing_core and existing_core.get("status", "active") == "active":
        raise HTTPException(status_code=409, detail="User is already an active ACM Core member")

    core_id = existing_core["id"] if existing_core else target_user["id"]
    now_ts = time.time()
    new_core = {
        "id": core_id,
        "name": target_user["name"],
        "email": target_user["email"],
        "enrollmentId": target_user.get("enrollmentId"),
        "role": "core",
        "title": (
            existing_core.get("title")
            if existing_core and existing_core.get("title")
            else "ACM Core Coordinator"
        ),
        "branch": target_user.get("branch", "CSE"),
        "academicYear": target_user.get("academicYear", "3rd Year"),
        "year": target_user.get("year"),
        "joinedAt": target_user.get("joinedAt", _utc_now_iso()[:10]),
        "platforms": target_user.get("platforms") or {},
        "status": "active",
        "emailVerified": True,
        "tokenValidAfter": now_ts,
    }
    updated_cores = (
        [new_core if c["id"] == existing_core["id"] else c for c in cores]
        if existing_core
        else cores + [new_core]
    )
    await state.repo.save_core_users(updated_cores)

    # If the promoted user was a Mentor, remove them from mentors list & unassign mentees.
    mentors = await state.repo.get_mentors()
    if any(m["id"] == target_id for m in mentors):
        await state.repo.save_mentors([m for m in mentors if m["id"] != target_id])
        all_members = await state.repo.get_members()
        unassigned_members = [m for m in all_members if m.get("mentorId") == target_id]
        for m in unassigned_members:
            await state.repo.save_member({**m, "mentorId": None})
        await state.repo.storage.update_json(
            "assignments/current.json",
            lambda curr: [
                {**a, "mentorId": None, "active": False}
                if a.get("mentorId") == target_id
                else a
                for a in (curr or [])
            ],
            f"chore(assignments): unassign mentees of mentor {target_id} promoted to core",
        )
        rotation = await state.repo.get_potd_rotation()
        if target_id in (rotation.get("mentorOrder") or []):
            next_order = [mid for mid in rotation["mentorOrder"] if mid != target_id]
            await state.repo.save_potd_rotation({**rotation, "mentorOrder": next_order})

    # If they have a member file, keep its role and valid-after timestamp in sync.
    existing_member = await state.repo.get_member_by_id(target_id)
    if existing_member:
        await state.repo.save_member(
            {
                **existing_member,
                "role": "core",
                "alsoMember": True,
                "status": "active",
                "tokenValidAfter": now_ts,
            }
        )

    cred = await state.auth_store.find_by_user_id(
        target_id
    ) or await state.auth_store.find_by_email(target_user["email"])
    if cred:
        await state.auth_store.upsert_credential(
            {
                **cred,
                "userId": core_id,
                "role": "core",
                "updatedAt": _utc_now_iso(),
            }
        )

    await state.audit.log(
        auth.user,
        "users.promote_to_core",
        "core",
        core_id,
        {"previousRole": target_user.get("role")},
    )
    await state.leaderboard_service.invalidate()
    return {"core": new_core}


@router.post("/{target_id}/demote-core")
async def demote_core_member(
    target_id: str,
    body: DemoteCoreRequest = DemoteCoreRequest(),
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    if target_id == auth.user_id:
        raise HTTPException(
            status_code=400, detail="Cannot demote your own ACM Core role"
        )

    cores = await state.repo.get_core_users()
    target_core = next((c for c in cores if c["id"] == target_id), None)
    if not target_core:
        raise HTTPException(
            status_code=404, detail="ACM Core member not found for demotion"
        )
    if is_main_admin(target_core) and not is_main_admin(auth.user):
        raise HTTPException(
            status_code=403,
            detail="Cannot demote the main ACM administrator account",
        )

    active_cores = [c for c in cores if c.get("status", "active") == "active"]
    if target_core.get("status", "active") == "active" and len(active_cores) <= 1:
        raise HTTPException(
            status_code=400, detail="Cannot demote the last active ACM Core member"
        )

    await state.repo.save_core_users([c for c in cores if c["id"] != target_id])
    now_ts = time.time()
    existing_member = await state.repo.get_member_by_id(target_id)

    if body.targetRole == "mentor":
        mentors = await state.repo.get_mentors()
        new_mentor = {
            "id": target_id,
            "name": target_core["name"],
            "email": target_core["email"],
            "enrollmentId": target_core.get("enrollmentId")
            or (existing_member or {}).get("enrollmentId"),
            "role": "mentor",
            "branch": target_core.get("branch", "CSE"),
            "academicYear": target_core.get("academicYear", "3rd Year"),
            "year": target_core.get("year") or (existing_member or {}).get("year"),
            "specialization": ["DSA", "Competitive Programming"],
            "maxCapacity": 15,
            "joinedAt": target_core.get("joinedAt", _utc_now_iso()[:10]),
            "platforms": target_core.get("platforms") or {},
            "status": "active",
            "emailVerified": True,
            "tokenValidAfter": now_ts,
        }
        updated_mentors = (
            [new_mentor if m["id"] == target_id else m for m in mentors]
            if any(m["id"] == target_id for m in mentors)
            else mentors + [new_mentor]
        )
        await state.repo.save_mentors(updated_mentors)
        if existing_member:
            await state.repo.save_member(
                {
                    **existing_member,
                    "role": "mentor",
                    "alsoMember": True,
                    "status": "active",
                    "tokenValidAfter": now_ts,
                }
            )
        result_user = new_mentor
    else:
        demoted_member = {
            **(existing_member or {}),
            "id": target_id,
            "name": target_core["name"],
            "email": target_core["email"],
            "enrollmentId": target_core.get("enrollmentId")
            or (existing_member or {}).get("enrollmentId"),
            "role": "member",
            "alsoMember": False,
            "branch": target_core.get("branch", "CSE"),
            "academicYear": target_core.get("academicYear", "2nd Year"),
            "year": target_core.get("year") or (existing_member or {}).get("year"),
            "semester": (existing_member or {}).get("semester", "Fall 2026"),
            "joinedAt": target_core.get("joinedAt", _utc_now_iso()[:10]),
            "platforms": target_core.get("platforms")
            or (existing_member or {}).get("platforms")
            or {},
            "mentorId": (existing_member or {}).get("mentorId"),
            "status": "active",
            "emailVerified": True,
            "tokenValidAfter": now_ts,
        }
        await state.repo.save_member(demoted_member)
        result_user = demoted_member

    cred = await state.auth_store.find_by_user_id(
        target_id
    ) or await state.auth_store.find_by_email(target_core["email"])
    if cred:
        await state.auth_store.upsert_credential(
            {
                **cred,
                "userId": target_id,
                "role": body.targetRole,
                "updatedAt": _utc_now_iso(),
            }
        )

    await state.audit.log(
        auth.user,
        "users.demote_from_core",
        "core",
        target_id,
        {"targetRole": body.targetRole},
    )
    await state.leaderboard_service.invalidate()
    return {"user": result_user}


@router.post("/{target_id}/deactivate")
async def deactivate_user(
    target_id: str,
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    if target_id == auth.user_id:
        raise HTTPException(status_code=400, detail="Cannot deactivate your own account")
    cores = await state.repo.get_core_users()
    target_core = next((c for c in cores if c["id"] == target_id), None)
    if target_core and is_main_admin(target_core) and not is_main_admin(auth.user):
        raise HTTPException(
            status_code=403,
            detail="Cannot deactivate the main ACM administrator account",
        )
    active_cores = [c for c in cores if c.get("status", "active") == "active"]
    if any(c["id"] == target_id and c.get("status", "active") == "active" for c in cores) and len(active_cores) <= 1:
        raise HTTPException(
            status_code=400, detail="Cannot deactivate the last active ACM Core member"
        )
    updated = await _update_any_user(
        state, target_id, {"status": "inactive", "tokenValidAfter": time.time()}
    )
    if not updated:
        raise HTTPException(status_code=404, detail="User not found")
    await state.leaderboard_service.invalidate()
    await state.audit.log(
        auth.user, "users.deactivate", updated.get("role", "user"), updated["id"]
    )
    return {"user": updated}


@router.post("/{target_id}/activate")
async def activate_user(
    target_id: str,
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    updated = await _update_any_user(state, target_id, {"status": "active"})
    if not updated:
        raise HTTPException(status_code=404, detail="User not found")
    await state.leaderboard_service.invalidate()
    await state.audit.log(
        auth.user, "users.activate", updated.get("role", "user"), updated["id"]
    )
    return {"user": updated}


@router.post("/{target_id}/reset-password")
async def core_reset_password(
    target_id: str,
    body: CoreResetPasswordRequest = CoreResetPasswordRequest(),
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    user = await state.repo.get_user_by_id(target_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if is_main_admin(user) and not is_main_admin(auth.user):
        raise HTTPException(
            status_code=403,
            detail="Only the main ACM administrator account can reset its own password",
        )

    if is_pending_email(user.get("email")):
        raise HTTPException(
            status_code=400,
            detail="User has not added an email yet; resend their invitation token instead",
        )
    temp_password = body.password or generate_temp_password()
    await state.auth_store.upsert_credential(
        {
            "userId": user["id"],
            "email": user["email"].lower(),
            "passwordHash": await asyncio.to_thread(hash_password, temp_password),
            "role": user["role"],
            "emailVerified": True,
            "updatedAt": _utc_now_iso(),
        }
    )
    updated = await _update_any_user(
        state,
        user["id"],
        {
            "status": "active",
            "emailVerified": True,
            "mustChangePassword": True,
            "tokenValidAfter": time.time(),
        },
    )
    await state.leaderboard_service.invalidate()
    await state.audit.log(
        auth.user, "users.reset_password", user.get("role", "user"), user["id"]
    )
    return {"user": updated or user, "temporaryPassword": temp_password}


@router.post("/{target_id}/resend-invite")
async def resend_invite(
    target_id: str,
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    user = await state.repo.get_user_by_id(target_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.get("status") != "invited":
        raise HTTPException(
            status_code=400, detail="Can only resend invite for users with invited status"
        )
    invite_token = await state.auth_store.create_invite(
        user["id"],
        (user.get("email") or "").lower() or make_pending_email(user["id"]),
        user["role"],
    )
    await state.audit.log(
        auth.user, "users.resend_invite", user.get("role", "user"), user["id"]
    )
    return {"user": user, "inviteToken": invite_token}


@router.post("/{target_id}/cancel-invite")
async def cancel_invite(
    target_id: str,
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    if target_id == auth.user_id:
        raise HTTPException(status_code=400, detail="Cannot cancel your own account")
    user = await state.repo.get_user_by_id(target_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.get("status") != "invited":
        raise HTTPException(
            status_code=400, detail="Can only cancel invites for users with invited status"
        )

    await state.auth_store.delete_credential(target_id)
    await state.repo.remove_invited_user(target_id)
    await state.audit.log(
        auth.user,
        "users.cancel_invite",
        user.get("role", "user"),
        user["id"],
        {"name": user.get("name"), "email": user.get("email") or ""},
    )
    return {"ok": True, "cancelledUserId": target_id, "user": user}
