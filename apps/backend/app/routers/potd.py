from __future__ import annotations

import asyncio
import math
import time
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
    is_main_admin,
    require_roles,
)
from ..models import (
    CreatePotdRequest,
    PatchPotdRequest,
    PotdFeedbackRequest,
    SubmitPotdRequest,
    UpdateRotationRequest,
    VerifyPotdRequest,
)
from ..scoring import is_submission_verified

router = APIRouter(prefix="/api/potd", tags=["potd"])

# No mentor turn on these IST dates; the rotation pauses and resumes after them.
# shortcut: a new holiday needs a deploy, move to rotation.json if they become regular.
POTD_HOLIDAYS = frozenset({"2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"})


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _ist_now() -> datetime:
    return datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)


def _resolve_assigned_mentor(date_str: str, rotation: Dict[str, Any]) -> Optional[str]:
    if date_str in POTD_HOLIDAYS:
        return None
    overrides = rotation.get("overrides") or {}
    if date_str in overrides:
        return overrides[date_str]
    order = rotation.get("mentorOrder") or []
    if not order:
        return None
    anchor_dt = datetime.fromisoformat(f"{rotation['anchorDate']}T00:00:00+00:00")
    target_dt = datetime.fromisoformat(f"{date_str}T00:00:00+00:00")
    diff_days = int((target_dt - anchor_dt).total_seconds() // 86400)
    diff_days -= sum(rotation["anchorDate"] <= h < date_str for h in POTD_HOLIDAYS)
    idx = diff_days % len(order)
    return order[idx]


@router.get("/rotation")
async def get_rotation(
    days: int = Query(7, ge=1, le=30),
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    rotation, mentors, history, rot_hist_res = await asyncio.gather(
        state.repo.get_potd_rotation(),
        state.repo.get_mentors(),
        state.repo.get_potd_history(),
        state.repo.storage.read_json("potds/rotation-history.json"),
    )
    rotation_history = (
        list(reversed(rot_hist_res.data))
        if (auth.role != "member" and rot_hist_res and rot_hist_res.data)
        else []
    )
    mentor_map = {m["id"]: m["name"] for m in mentors}
    potd_by_date = {p["date"]: p for p in history}
    today_dt = _ist_now().replace(hour=0, minute=0, second=0, microsecond=0)
    today_str = today_dt.strftime("%Y-%m-%d")

    schedule: List[Dict[str, Any]] = []
    for i in range(days):
        d = (today_dt + timedelta(days=i)).strftime("%Y-%m-%d")
        mentor_id = _resolve_assigned_mentor(d, rotation) or ""
        is_holiday = d in POTD_HOLIDAYS
        potd_entry = potd_by_date.get(d)
        if (
            potd_entry
            and potd_entry.get("status") == "cancelled"
            and not is_main_admin(auth.user)
        ):
            potd_entry = None
        elif auth.role == "member" and potd_entry and (
            d > today_str or potd_entry.get("status") != "published"
        ):
            potd_entry = None
        schedule.append(
            {
                "date": d,
                "mentorId": mentor_id,
                "mentorName": (
                    "Holiday"
                    if is_holiday
                    else mentor_map.get(mentor_id) or mentor_id or "Unassigned"
                ),
                "holiday": is_holiday,
                "potd": potd_entry,
            }
        )

    return {
        "rotation": rotation,
        "today": schedule[0] if schedule else None,
        "schedule": schedule,
        "history": rotation_history,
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
    rot_entry = {
        "id": f"rot-{uuid.uuid4().hex[:8]}",
        "changedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "changedBy": auth.user_id,
        "changedByName": auth.user.get("name", auth.user_id),
        "previousAnchorDate": existing.get("anchorDate"),
        "newAnchorDate": updated["anchorDate"],
        "previousOrder": existing.get("mentorOrder") or [],
        "newOrder": updated["mentorOrder"],
    }
    updated_history_res = await state.repo.storage.update_json(
        "potds/rotation-history.json",
        lambda curr: (curr or []) + [rot_entry],
        "chore(potd): log rotation sequence change",
    )
    await state.audit.log(
        auth.user,
        "potd.rotation_update",
        "potd",
        "rotation",
        {"anchorDate": updated["anchorDate"], "mentorOrder": updated["mentorOrder"]},
    )
    return {
        "rotation": updated,
        "history": list(reversed(updated_history_res.get("data") or [])),
    }


@router.get("/today")
async def get_today_potd(
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    ist_now = _ist_now()
    today = ist_now.strftime("%Y-%m-%d")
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
    if potd and potd.get("status") == "scheduled":
        potd = {**potd, "status": "published"}
        await state.repo.save_potd(potd)
        await state.leaderboard_service.invalidate()

    if (not potd or potd.get("status") != "published") and ist_now.hour < 3:
        yesterday = (ist_now - timedelta(days=1)).strftime("%Y-%m-%d")
        prev_potd = await state.repo.get_potd_by_date(yesterday)
        if prev_potd and prev_potd.get("status") == "published":
            potd = prev_potd

    if not potd or potd.get("status") != "published":
        potd = None

    today_turn = {
        "date": today,
        "mentorId": assigned_id,
        "mentorName": "Holiday" if today in POTD_HOLIDAYS else assigned_name,
        "holiday": today in POTD_HOLIDAYS,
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
    if not member and auth.role in ("core", "mentor"):
        member = await state.repo.get_user_by_id(member_id)
    if not member:
        raise HTTPException(
            status_code=400,
            detail="Only active platform-linked accounts can auto-detect submissions",
        )

    cooldown_ms = 60_000.0
    if auth.role == "member":
        now_ms = time.time() * 1000.0
        prev_ms = state.last_auto_detect_ms.get(member_id)
        if state.redis_client and state.redis_client.enabled:
            raw_prev = await state.redis_client.get(
                state.redis_client.key("potd", "ad", member_id)
            )
            if raw_prev is not None:
                try:
                    prev_ms = float(raw_prev)
                except ValueError:
                    pass
        if prev_ms is not None:
            elapsed = now_ms - prev_ms
            if elapsed < cooldown_ms:
                retry_sec = max(1, math.ceil((cooldown_ms - max(0.0, elapsed)) / 1000.0))
                return JSONResponse(
                    status_code=429,
                    content={
                        "error": f"Auto-detect cooldown active. Please wait {retry_sec}s before trying again.",
                        "retryAfterSeconds": retry_sec,
                    },
                )
        state.last_auto_detect_ms[member_id] = now_ms
        if state.redis_client and state.redis_client.enabled:
            await state.redis_client.set(
                state.redis_client.key("potd", "ad", member_id),
                str(now_ms),
                ex=int(cooldown_ms / 1000),
            )

    try:
        sync_result = await state.sync_service.sync_member(member_id)
    except Exception:
        if auth.role == "member":
            state.last_auto_detect_ms.pop(member_id, None)
            if state.redis_client and state.redis_client.enabled:
                await state.redis_client.unlink(
                    [state.redis_client.key("potd", "ad", member_id)]
                )
        raise
    profile = sync_result.get("profile") or await state.repo.get_cp_profile(member_id)
    if not profile:
        subs = await state.repo.get_member_submissions(member_id)
        return {
            "detected": [],
            "alreadyVerified": [],
            "alreadyPending": [],
            "checkedPotds": 0,
            "submissions": subs,
            "syncWarnings": sync_result.get("errors") or [],
            "syncResult": sync_result,
        }

    result = await state.auto_detect.detect_for_member(
        member_id, profile, target_date
    )
    if result["detected"]:
        await state.leaderboard_service.invalidate()
    subs = await state.repo.get_member_submissions(member_id)
    newly_ids = set(sync_result.get("autoDetectedPotds") or [])
    newly_from_sync = [s for s in subs if s.get("potdId") in newly_ids]

    detected_ids = {d["id"] for d in result["detected"]}
    all_detected = list(result["detected"]) + [
        s for s in newly_from_sync if s["id"] not in detected_ids
    ]
    all_det_ids = {d["id"] for d in all_detected}
    already_verified = [
        s for s in result.get("alreadyVerified", []) if s["id"] not in all_det_ids
    ]
    already_pending = [
        s for s in result.get("alreadyPending", []) if s["id"] not in all_det_ids
    ]

    return {
        "detected": all_detected,
        "alreadyVerified": already_verified,
        "alreadyPending": already_pending,
        "checkedPotds": result["checkedPotds"],
        "submissions": subs,
        "syncWarnings": sync_result.get("errors") or [],
    }


@router.get("/history")
async def get_potd_history(
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    today = _ist_now().strftime("%Y-%m-%d")
    history, my_subs = await asyncio.gather(
        state.repo.get_potd_history(),
        state.repo.get_member_submissions(auth.user_id),
    )
    show_cancelled = is_main_admin(auth.user)
    visible_history = [
        p
        for p in history
        if (show_cancelled or p.get("status") != "cancelled")
        and (
            auth.role != "member"
            or (p.get("date", "") <= today and p.get("status") != "scheduled")
        )
    ]
    sub_map = {s["potdId"]: s for s in my_subs}
    return {
        "potds": [{**p, "mySubmission": sub_map.get(p["id"])} for p in visible_history]
    }


@router.get("/pending")
async def get_pending_submissions(
    auth: AuthContext = Depends(require_roles("core", "mentor")),
    state: AppState = Depends(get_state),
):
    members, mentors, cores, all_subs, potds = await asyncio.gather(
        state.repo.get_members(),
        state.repo.get_mentors(),
        state.repo.get_core_users(),
        state.repo.get_all_submissions(),
        state.repo.get_potd_history(),
    )
    visible_ids = {
        m["id"]
        for m in members
        if auth.role == "core" or m.get("mentorId") == auth.user_id
    }
    if auth.role == "core":
        visible_ids |= {u["id"] for u in mentors} | {u["id"] for u in cores}
    member_map = {
        u["id"]: u for u in (cores + mentors + members)
    }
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
        if body.date in POTD_HOLIDAYS:
            raise HTTPException(
                status_code=403, detail=f"{body.date} is a POTD holiday"
            )
        if not assigned_mentor_id or assigned_mentor_id != auth.user_id:
            turn_name = (
                next(
                    (m["name"] for m in mentors if m["id"] == assigned_mentor_id),
                    assigned_mentor_id,
                )
                if assigned_mentor_id
                else "another assigned mentor"
            )
            raise HTTPException(
                status_code=403,
                detail=f"It is {turn_name}'s turn to post the POTD for {body.date}",
            )

    today = _ist_now().strftime("%Y-%m-%d")
    effective_status = (
        "scheduled"
        if body.date > today and body.status == "published"
        else body.status
    )
    history = await state.repo.get_potd_history()
    potd_id = f"POTD-{body.date}-{uuid.uuid4().hex[:6]}"
    next_day = (datetime.strptime(body.date, "%Y-%m-%d") + timedelta(days=1)).strftime(
        "%Y-%m-%d"
    )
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
        "deadline": body.deadline or f"{next_day}T03:00:00",
        "createdBy": auth.user_id,
        "createdByName": auth.user["name"],
        "assignedMentorId": assigned_mentor_id or auth.user_id,
        "createdAt": _utc_now_iso(),
        "status": effective_status,
    }
    await state.repo.save_potd(potd)

    if potd["status"] == "published":
        await state.leaderboard_service.invalidate()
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
    today = _ist_now().strftime("%Y-%m-%d")
    if (
        auth.role == "mentor"
        and patch_dict.get("status") == "published"
        and str(existing.get("date") or "") > today
    ):
        patch_dict["status"] = "scheduled"
    updated = {
        **existing,
        **patch_dict,
        "id": existing["id"],
        "date": existing["date"],
        "createdBy": existing.get("createdBy"),
    }
    await state.repo.save_potd(updated)
    await state.leaderboard_service.invalidate()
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
    if potd.get("status") != "published":
        raise HTTPException(
            status_code=400, detail="Submissions are only accepted for published POTDs"
        )

    now = datetime.now(timezone.utc)
    try:
        dl_raw = str(potd.get("deadline") or "")
        if not dl_raw:
            is_late = False
        else:
            import re as _re

            has_tz = bool(_re.search(r"(Z|[+-]\d{2}:\d{2})$", dl_raw))
            dl_dt = datetime.fromisoformat(
                dl_raw.replace("Z", "+00:00") if has_tz else f"{dl_raw}+05:30"
            )
            is_late = now.timestamp() > dl_dt.timestamp()
    except ValueError:
        is_late = False

    member_id = auth.user_id
    existing = await state.repo.get_member_submissions(member_id)
    prev = next((s for s in existing if s.get("potdId") == potd["id"]), None)
    if prev and prev.get("status") in ("Verified", "Rejected"):
        raise HTTPException(
            status_code=409,
            detail=f"Cannot overwrite a {prev['status'].lower()} POTD submission",
        )
    submission = {
        "id": f"sub-{uuid.uuid4().hex[:8]}",
        "potdId": potd["id"],
        "date": potd["date"],
        "memberId": member_id,
        "potdTitle": potd["title"],
        "status": "Late" if is_late else "Submitted Manually",
        "proofUrl": body.proofUrl or None,
        "notes": body.notes,
        "submittedAt": now.isoformat().replace("+00:00", "Z"),
        "isLate": is_late,
    }
    filtered = [s for s in existing if s.get("potdId") != potd["id"]]
    await state.repo.save_member_submissions(member_id, [submission] + filtered)
    await state.leaderboard_service.invalidate()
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
    if body.memberId == auth.user_id:
        raise HTTPException(
            status_code=403, detail="You cannot verify your own POTD submission"
        )
    member = await state.repo.get_member_by_id(body.memberId)
    if not member and auth.role == "core":
        member = await state.repo.get_user_by_id(body.memberId)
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
    await state.leaderboard_service.invalidate()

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


@router.post("/feedback")
async def add_potd_feedback(
    body: PotdFeedbackRequest,
    auth: AuthContext = Depends(require_roles("core", "mentor")),
    state: AppState = Depends(get_state),
):
    if body.memberId == auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="You cannot leave feedback on your own POTD submission",
        )
    member = await state.repo.get_member_by_id(body.memberId)
    if not member and auth.role == "core":
        member = await state.repo.get_user_by_id(body.memberId)
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    if auth.role == "mentor" and member.get("mentorId") != auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="Mentors can only give feedback on their assigned members' submissions",
        )

    subs = await state.repo.get_member_submissions(body.memberId)
    idx = next((i for i, s in enumerate(subs) if s.get("id") == body.submissionId), -1)
    if idx < 0:
        raise HTTPException(status_code=404, detail="Submission not found")

    updated = {
        **subs[idx],
        "mentorFeedback": body.feedback.strip(),
        "feedbackBy": auth.user_id,
        "feedbackByName": auth.user.get("name", auth.user_id),
        "feedbackAt": _utc_now_iso(),
    }
    copy = list(subs)
    copy[idx] = updated
    await state.repo.save_member_submissions(body.memberId, copy)
    await state.leaderboard_service.invalidate()

    await state.repo.create_notification(
        {
            "recipientId": body.memberId,
            "type": "announcement",
            "title": f"Mentor Feedback on {updated.get('potdTitle', 'POTD')}",
            "message": f"{auth.user.get('name', 'Your mentor')}: {body.feedback.strip()}",
            "link": "/potd",
        }
    )
    await state.audit.log(
        auth.user,
        "potd.feedback",
        "submission",
        updated["id"],
        {"memberId": body.memberId},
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
            "autoDetected": bool((sub_map.get(m["id"]) or {}).get("autoDetected")),
        }
        for m in scoped
    ]
    verified = sum(1 for r in rows if is_submission_verified(r))
    pending = sum(
        1
        for r in rows
        if not is_submission_verified(r)
        and r["status"] in ("Submitted", "Submitted Manually", "Late")
    )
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
