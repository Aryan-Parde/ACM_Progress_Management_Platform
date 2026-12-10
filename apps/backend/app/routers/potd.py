from __future__ import annotations

import asyncio
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from fastapi.responses import JSONResponse

from ..dependencies import (
    AppState,
    AuthContext,
    get_current_auth,
    get_state,
    require_roles,
)
from ..models import (
    CreatePotdRequest,
    PatchPotdRequest,
    SubmitPotdRequest,
    UpdateRotationRequest,
    VerifyPotdRequest,
)

router = APIRouter(prefix="/api/potd", tags=["potd"])


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _resolve_assigned_mentor(date_str: str, rotation: Dict[str, Any]) -> Optional[str]:
    overrides = rotation.get("overrides") or {}
    if date_str in overrides:
        return overrides[date_str]
    order = rotation.get("mentorOrder") or []
    if not order:
        return None
    anchor_dt = datetime.fromisoformat(f"{rotation['anchorDate']}T00:00:00+00:00")
    target_dt = datetime.fromisoformat(f"{date_str}T00:00:00+00:00")
    diff_days = int((target_dt - anchor_dt).total_seconds() // 86400)
    idx = diff_days % len(order)
    return order[idx]


@router.get("/rotation")
async def get_rotation(
    days: int = Query(7, ge=1, le=30),
    _auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    rotation, mentors, history = await asyncio.gather(
        state.repo.get_potd_rotation(),
        state.repo.get_mentors(),
        state.repo.get_potd_history(),
    )
    mentor_map = {m["id"]: m["name"] for m in mentors}
    potd_by_date = {p["date"]: p for p in history}
    today_dt = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)

    schedule: List[Dict[str, Any]] = []
    for i in range(days):
        d = (today_dt + timedelta(days=i)).strftime("%Y-%m-%d")
        mentor_id = _resolve_assigned_mentor(d, rotation) or ""
        schedule.append(
            {
                "date": d,
                "mentorId": mentor_id,
                "mentorName": mentor_map.get(mentor_id) or mentor_id or "Unassigned",
                "potd": potd_by_date.get(d),
            }
        )

    return {
        "rotation": rotation,
        "today": schedule[0] if schedule else None,
        "schedule": schedule,
    }


@router.put("/rotation")
async def update_rotation(
    body: UpdateRotationRequest,
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    existing = await state.repo.get_potd_rotation()
    updated = {
        "anchorDate": body.anchorDate or existing["anchorDate"],
        "mentorOrder": body.mentorOrder,
        "overrides": (
            body.overrides
            if body.overrides is not None
            else (existing.get("overrides") or {})
        ),
    }
    await state.repo.save_potd_rotation(updated)
    await state.audit.log(
        auth.user,
        "potd.rotation_update",
        "potd",
        "rotation",
        {"anchorDate": updated["anchorDate"], "mentorOrder": updated["mentorOrder"]},
    )
    return {"rotation": updated}


@router.get("/today")
async def get_today_potd(
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    rotation, mentors = await asyncio.gather(
        state.repo.get_potd_rotation(),
        state.repo.get_mentors(),
    )
    assigned_id = _resolve_assigned_mentor(today, rotation)
    assigned_name = (
        next((m["name"] for m in mentors if m["id"] == assigned_id), assigned_id)
        if assigned_id
        else None
    )

    potd = await state.repo.get_potd_by_date(today)
    if not potd or potd.get("status") == "cancelled":
        history = await state.repo.get_potd_history()
        potd = next((p for p in history if p.get("status") == "published"), None)

    today_turn = {
        "date": today,
        "mentorId": assigned_id,
        "mentorName": assigned_name,
    }
    if not potd:
        return {"potd": None, "mySubmission": None, "todayTurn": today_turn}

    subs = await state.repo.get_member_submissions(auth.user_id)
    my_sub = next((s for s in subs if s.get("potdId") == potd["id"]), None)
    return {"potd": potd, "mySubmission": my_sub, "todayTurn": today_turn}


@router.post("/auto-detect")
async def auto_detect_potd(
    payload: Optional[Dict[str, Any]] = Body(default=None),
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    member_id = auth.user_id
    target_date = (
        payload.get("date")
        if isinstance(payload, dict) and isinstance(payload.get("date"), str)
        else None
    )
    member = await state.repo.get_member_by_id(member_id)
    if not member:
        raise HTTPException(
            status_code=400,
            detail="Only member/mentoring-member accounts can auto-detect submissions",
        )

    sync_result = await state.sync_service.sync_member(member_id)
    profile = sync_result.get("profile") or await state.repo.get_cp_profile(member_id)
    if not profile:
        return {"detected": [], "checkedPotds": 0, "syncResult": sync_result}

    result = await state.auto_detect.detect_for_member(
        member_id, profile, target_date
    )
    subs = await state.repo.get_member_submissions(member_id)
    newly_ids = set(sync_result.get("autoDetectedPotds") or [])
    newly_from_sync = [s for s in subs if s.get("potdId") in newly_ids]

    detected_ids = {d["id"] for d in result["detected"]}
    all_detected = list(result["detected"]) + [
        s for s in newly_from_sync if s["id"] not in detected_ids
    ]
    all_det_ids = {d["id"] for d in all_detected}
    already_verified = [
        s for s in result["alreadyVerified"] if s["id"] not in all_det_ids
    ]

    return {
        "detected": all_detected,
        "alreadyVerified": already_verified,
        "checkedPotds": result["checkedPotds"],
        "submissions": subs,
        "syncWarnings": sync_result.get("errors") or [],
    }


@router.get("/history")
async def get_potd_history(
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    history, my_subs = await asyncio.gather(
        state.repo.get_potd_history(),
        state.repo.get_member_submissions(auth.user_id),
    )
    sub_map = {s["potdId"]: s for s in my_subs}
    return {
        "potds": [{**p, "mySubmission": sub_map.get(p["id"])} for p in history]
    }


@router.get("/pending")
async def get_pending_submissions(
    auth: AuthContext = Depends(require_roles("core", "mentor")),
    state: AppState = Depends(get_state),
):
    members, all_subs, potds = await asyncio.gather(
        state.repo.get_members(),
        state.repo.get_all_submissions(),
        state.repo.get_potd_history(),
    )
    visible_ids = {
        m["id"]
        for m in members
        if auth.role == "core" or m.get("mentorId") == auth.user_id
    }
    member_map = {m["id"]: m for m in members}
    potd_map = {p["id"]: p for p in potds}

    queue = [
        {
            **s,
            "memberName": (member_map.get(s["memberId"]) or {}).get(
                "name", s["memberId"]
            ),
            "potdTitle": (potd_map.get(s["potdId"]) or {}).get(
                "title", s.get("potdTitle") or s["potdId"]
            ),
        }
        for s in all_subs
        if s.get("memberId") in visible_ids
    ]
    queue.sort(key=lambda s: str(s.get("submittedAt", "")), reverse=True)
    return {"submissions": queue}


@router.post("")
async def create_potd(
    body: CreatePotdRequest,
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    if auth.role == "member":
        raise HTTPException(status_code=403, detail="Members cannot publish POTDs")

    settings, rotation, mentors = await asyncio.gather(
        state.repo.get_platform_settings(),
        state.repo.get_potd_rotation(),
        state.repo.get_mentors(),
    )
    assigned_mentor_id = _resolve_assigned_mentor(body.date, rotation)

    if auth.role == "mentor":
        if not (settings.get("mentorPermissions") or {}).get(
            "canPublishPotdOnTurn", True
        ):
            raise HTTPException(
                status_code=403, detail="Mentor POTD publishing is disabled by Core"
            )
        if assigned_mentor_id and assigned_mentor_id != auth.user_id:
            turn_name = next(
                (m["name"] for m in mentors if m["id"] == assigned_mentor_id),
                assigned_mentor_id,
            )
            raise HTTPException(
                status_code=403,
                detail=f"It is {turn_name}'s turn to post the POTD for {body.date}",
            )

    history = await state.repo.get_potd_history()
    potd_id = f"POTD-{body.date[:4]}-{str(len(history) + 1).zfill(3)}"
    potd = {
        "id": potd_id,
        "date": body.date,
        "title": body.title,
        "platform": body.platform,
        "difficulty": body.difficulty,
        "topics": body.topics,
        "url": body.url,
        "description": body.description,
        "hints": body.hints,
        "deadline": body.deadline or f"{body.date}T23:59:00",
        "createdBy": auth.user_id,
        "createdByName": auth.user["name"],
        "assignedMentorId": assigned_mentor_id or auth.user_id,
        "createdAt": _utc_now_iso(),
        "status": body.status,
    }
    await state.repo.save_potd(potd)

    if potd["status"] == "published":
        await state.repo.create_notification(
            {
                "recipientId": "all",
                "type": "potd_published",
                "title": f"New POTD by {auth.user['name']}: {potd['title']}",
                "message": f"{potd['difficulty']} problem on {potd['platform']} is live for all members!",
                "link": "/potd",
            }
        )

    await state.audit.log(
        auth.user,
        "potd.create",
        "potd",
        potd_id,
        {"date": potd["date"], "title": potd["title"]},
    )
    return JSONResponse(status_code=201, content={"potd": potd})


@router.patch("/{potd_id}")
async def patch_potd(
    potd_id: str,
    patch: PatchPotdRequest,
    auth: AuthContext = Depends(require_roles("core", "mentor")),
    state: AppState = Depends(get_state),
):
    history = await state.repo.get_potd_history()
    existing = next((p for p in history if p.get("id") == potd_id), None)
    if not existing:
        raise HTTPException(status_code=404, detail="POTD not found")
    if auth.role == "mentor" and existing.get("createdBy") != auth.user_id:
        raise HTTPException(
            status_code=403, detail="Mentors can only edit POTDs they created"
        )

    patch_dict = patch.model_dump(exclude_none=True)
    updated = {**existing, **patch_dict}
    await state.repo.save_potd(updated)
    await state.audit.log(auth.user, "potd.update", "potd", existing["id"], patch_dict)
    return {"potd": updated}


@router.post("/submit")
async def submit_potd(
    body: SubmitPotdRequest,
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    potd = await state.repo.get_potd_by_date(body.date)
    if not potd or potd.get("id") != body.potdId:
        raise HTTPException(status_code=404, detail="POTD not found for this date")

    now = datetime.now(timezone.utc)
    try:
        dl_raw = potd["deadline"]
        dl_dt = (
            datetime.fromisoformat(dl_raw.replace("Z", "+00:00"))
            if ("Z" in dl_raw or "+" in dl_raw)
            else datetime.fromisoformat(f"{dl_raw}+05:30")
        )
        is_late = now.timestamp() > dl_dt.timestamp()
    except ValueError:
        is_late = False

    member_id = auth.user_id
    existing = await state.repo.get_member_submissions(member_id)
    submission = {
        "id": f"sub-{uuid.uuid4().hex[:8]}",
        "potdId": potd["id"],
        "date": potd["date"],
        "memberId": member_id,
        "potdTitle": potd["title"],
        "status": "Late" if is_late else "Submitted",
        "proofUrl": body.proofUrl or None,
        "notes": body.notes,
        "submittedAt": now.isoformat().replace("+00:00", "Z"),
        "isLate": is_late,
    }
    filtered = [s for s in existing if s.get("potdId") != potd["id"]]
    await state.repo.save_member_submissions(member_id, [submission] + filtered)
    await state.audit.log(
        auth.user,
        "potd.submit",
        "submission",
        submission["id"],
        {"potdId": potd["id"], "isLate": is_late},
    )
    return JSONResponse(status_code=201, content={"submission": submission})


@router.post("/verify")
async def verify_submission(
    body: VerifyPotdRequest,
    auth: AuthContext = Depends(require_roles("core", "mentor")),
    state: AppState = Depends(get_state),
):
    member = await state.repo.get_member_by_id(body.memberId)
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    if auth.role == "mentor" and member.get("mentorId") != auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="Mentors can only verify submissions of their assigned members",
        )

    subs = await state.repo.get_member_submissions(body.memberId)
    idx = next((i for i, s in enumerate(subs) if s.get("id") == body.submissionId), -1)
    if idx < 0:
        raise HTTPException(status_code=404, detail="Submission not found")

    updated = {
        **subs[idx],
        "status": body.decision,
        "verifiedBy": auth.user_id,
        "verifiedAt": _utc_now_iso(),
        "verifierComment": body.comment,
    }
    copy = list(subs)
    copy[idx] = updated
    await state.repo.save_member_submissions(body.memberId, copy)

    await state.repo.create_notification(
        {
            "recipientId": body.memberId,
            "type": "potd_verified" if body.decision == "Verified" else "potd_rejected",
            "title": (
                "POTD Submission Verified"
                if body.decision == "Verified"
                else "POTD Submission Needs Attention"
            ),
            "message": (
                body.comment
                or f"Your POTD submission for {updated['date']} was marked {body.decision}."
            ),
            "link": "/potd",
        }
    )
    await state.audit.log(
        auth.user,
        "potd.verify",
        "submission",
        updated["id"],
        {"memberId": body.memberId, "decision": body.decision},
    )
    return {"submission": updated}


@router.get("/{potd_id}/analytics")
async def potd_analytics(
    potd_id: str,
    auth: AuthContext = Depends(require_roles("core", "mentor")),
    state: AppState = Depends(get_state),
):
    members, all_subs = await asyncio.gather(
        state.repo.get_members(),
        state.repo.get_all_submissions(),
    )
    scoped = [
        m
        for m in members
        if m.get("status") == "active"
        and (auth.role == "core" or m.get("mentorId") == auth.user_id)
    ]
    sub_map = {s["memberId"]: s for s in all_subs if s.get("potdId") == potd_id}
    rows = [
        {
            "memberId": m["id"],
            "name": m["name"],
            "status": (sub_map.get(m["id"]) or {}).get("status", "Not Started"),
            "submittedAt": (sub_map.get(m["id"]) or {}).get("submittedAt"),
        }
        for m in scoped
    ]
    verified = sum(1 for r in rows if r["status"] == "Verified")
    pending = sum(1 for r in rows if r["status"] in ("Submitted", "Late"))
    completed = sum(
        1 for r in rows if r["status"] not in ("Not Started", "Rejected")
    )
    return {
        "potdId": potd_id,
        "totalAssigned": len(scoped),
        "completedCount": completed,
        "pendingCount": pending,
        "verifiedCount": verified,
        "completionPercentage": round((completed / len(scoped)) * 100) if scoped else 0,
        "members": rows,
    }
