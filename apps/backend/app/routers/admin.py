from __future__ import annotations

import asyncio
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import JSONResponse, Response

from ..csv_utils import build_csv
from ..dependencies import (
    AppState,
    AuthContext,
    get_state,
    require_main_admin,
    require_roles,
)
from ..models import (
    AdminNoticeRequest,
    AssignMentorRequest,
    BatchRequest,
    SettingsPatchRequest,
    SyncContestsRequest,
)

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/overview")
async def admin_overview(
    _auth: AuthContext = Depends(require_main_admin()),
    state: AppState = Depends(get_state),
):
    (
        members,
        mentors,
        potds,
        assignments,
        assignment_history,
        settings,
        audit_logs,
    ) = await asyncio.gather(
        state.repo.get_members(),
        state.repo.get_mentors(),
        state.repo.get_potd_history(),
        state.repo.get_current_assignments(),
        state.repo.get_assignment_history(),
        state.repo.get_platform_settings(),
        state.repo.get_audit_logs(25),
    )
    return {
        "counts": {
            "members": len(members),
            "activeMembers": sum(1 for m in members if m.get("status") == "active"),
            "mentors": len(mentors),
            "potds": len(potds),
            "assignments": len(assignments),
        },
        "settings": settings,
        "assignmentHistory": list(reversed(assignment_history[-20:])),
        "recentAuditLogs": audit_logs,
    }


@router.get("/notices")
async def list_club_notices(
    limit: int = Query(20, ge=1, le=100),
    _auth: AuthContext = Depends(require_main_admin()),
    state: AppState = Depends(get_state),
):
    return {"notices": await state.repo.get_club_notices(limit)}


@router.post("/notices")
async def post_club_notice(
    body: AdminNoticeRequest,
    auth: AuthContext = Depends(require_main_admin()),
    state: AppState = Depends(get_state),
):
    notif = await state.repo.create_notification(
        {
            "recipientId": "all",
            "type": "announcement",
            "title": body.title,
            "message": body.message,
            "postedBy": auth.user.get("name") or "ACM Admin",
            "postedById": auth.user_id,
        }
    )
    await state.audit.log(
        auth.user,
        "admin.post_notice",
        "notification",
        notif["id"],
        {"recipientId": "all", "title": body.title},
    )
    return JSONResponse(status_code=201, content={"notification": notif})


@router.post("/assign-mentor")
async def admin_assign_mentor(
    body: AssignMentorRequest,
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    if body.memberId == body.mentorId:
        raise HTTPException(
            status_code=400, detail="A user cannot be assigned as their own mentor"
        )
    member, mentors = await asyncio.gather(
        state.repo.get_member_by_id(body.memberId),
        state.repo.get_mentors(),
    )
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    target_mentor = next((m for m in mentors if m["id"] == body.mentorId), None)
    if not target_mentor or target_mentor.get("status", "active") != "active":
        raise HTTPException(status_code=404, detail="Active target mentor not found")

    assignment = await state.repo.assign_member_to_mentor(
        body.memberId,
        body.mentorId,
        auth.user_id,
        body.semester,
        body.academicYear,
        body.reason,
    )
    await state.leaderboard_service.invalidate()
    await state.repo.create_notification(
        {
            "recipientId": body.memberId,
            "type": "announcement",
            "title": "Mentor Assignment Updated",
            "message": f"You have been assigned to mentor {target_mentor['name']}.",
            "link": "/dashboard",
        }
    )
    await state.audit.log(
        auth.user,
        "admin.assign_mentor",
        "assignment",
        body.memberId,
        body.model_dump(),
    )
    return {"assignment": assignment}


@router.get("/audit-logs")
async def get_audit_logs(
    limit: int = Query(100, ge=1, le=200),
    _auth: AuthContext = Depends(require_main_admin()),
    state: AppState = Depends(get_state),
):
    return {"logs": await state.repo.get_audit_logs(limit)}


@router.get("/settings")
async def get_settings(
    _auth: AuthContext = Depends(require_main_admin()),
    state: AppState = Depends(get_state),
):
    return {"settings": await state.repo.get_platform_settings()}


@router.patch("/settings")
async def patch_settings(
    patch: SettingsPatchRequest,
    auth: AuthContext = Depends(require_main_admin()),
    state: AppState = Depends(get_state),
):
    patch_dict = patch.model_dump(exclude_none=True)
    current = await state.repo.get_platform_settings()
    if "activeBatchId" in patch_dict:
        known_ids = {b.get("id") for b in (current.get("batches") or [])}
        if patch_dict["activeBatchId"] not in known_ids:
            raise HTTPException(status_code=400, detail="activeBatchId does not match an existing batch")
    updated = {**current, **patch_dict}
    if "integrationsEnabled" in patch_dict:
        updated["integrationsEnabled"] = {
            **(current.get("integrationsEnabled") or {}),
            **patch_dict["integrationsEnabled"],
        }
    if "mentorPermissions" in patch_dict:
        updated["mentorPermissions"] = {
            **(current.get("mentorPermissions") or {}),
            **patch_dict["mentorPermissions"],
        }
    await state.repo.save_platform_settings(updated)
    if "scoringWeights" in patch_dict:
        await state.leaderboard_service.invalidate()
    await state.audit.log(
        auth.user, "admin.update_settings", "settings", "platform", patch_dict
    )
    return {"settings": updated}


@router.get("/batches")
async def get_batches(
    _auth: AuthContext = Depends(require_main_admin()),
    state: AppState = Depends(get_state),
):
    settings = await state.repo.get_platform_settings()
    return {
        "activeBatchId": settings.get("activeBatchId"),
        "batches": settings.get("batches") or [],
    }


@router.post("/batches")
async def create_batch(
    body: BatchRequest,
    auth: AuthContext = Depends(require_main_admin()),
    state: AppState = Depends(get_state),
):
    settings = await state.repo.get_platform_settings()
    new_batch = {**body.model_dump(), "id": f"batch-{uuid.uuid4().hex[:8]}"}
    batches = [
        {**b, "active": False} if body.active else b
        for b in (settings.get("batches") or [])
    ]
    batches.insert(0, new_batch)
    updated = {
        **settings,
        "activeBatchId": (
            new_batch["id"] if body.active else settings.get("activeBatchId")
        ),
        "batches": batches,
    }
    await state.repo.save_platform_settings(updated)
    await state.audit.log(
        auth.user, "admin.create_batch", "batch", new_batch["id"], body.model_dump()
    )
    return JSONResponse(
        status_code=201, content={"batch": new_batch, "settings": updated}
    )


@router.post("/sync-all")
async def sync_all(
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    summary = await state.sync_service.sync_all_members()
    await state.audit.log(
        auth.user,
        "admin.sync_all",
        "sync",
        "club",
        {
            "syncedCount": summary["syncedCount"],
            "failedCount": summary["failedCount"],
        },
    )
    return summary


@router.post("/sync-contests")
async def sync_contests(
    body: Optional[SyncContestsRequest] = None,
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    req = body or SyncContestsRequest()
    summary = await state.sync_service.sync_contests(
        date_str=req.date,
        platform=req.platform,
        contest_id=req.contestId,
    )
    await state.audit.log(
        auth.user,
        "admin.sync_contests",
        "sync",
        "contests",
        {
            "date": summary["date"],
            "platform": summary["platform"],
            "contestId": summary["contestId"],
            "participantsRecorded": summary["participantsRecorded"],
            "errorCount": len(summary["errors"]),
        },
    )
    return summary


@router.get("/export")
async def export_club(
    format: Optional[str] = Query("json"),
    auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    leaderboard = await state.leaderboard_service.get_leaderboard("acm-overall")
    await state.audit.log(
        auth.user, "admin.export", "report", "club", {"format": format or "json"}
    )
    if format == "csv":
        header = [
            "rank",
            "memberId",
            "name",
            "branch",
            "academicYear",
            "mentorName",
            "acmScore",
            "leetcodeRating",
            "leetcodeSolved",
            "codeforcesRating",
            "codeforcesSolved",
            "codechefRating",
            "potdsVerified",
        ]
        rows = [
            [
                e["rank"],
                e["memberId"],
                e["name"],
                e["branch"],
                e["academicYear"],
                e.get("mentorName") or "",
                e["acmScore"],
                e.get("leetcodeRating") if e.get("leetcodeRating") is not None else "",
                e["leetcodeSolved"],
                e.get("codeforcesRating") if e.get("codeforcesRating") is not None else "",
                e["codeforcesSolved"],
                e.get("codechefRating") if e.get("codechefRating") is not None else "",
                e["potdsVerified"],
            ]
            for e in leaderboard["entries"]
        ]
        return Response(
            content=build_csv(header, rows),
            media_type="text/csv",
            headers={
                "Content-Disposition": 'attachment; filename="acm-ascent-club-report.csv"'
            },
        )
    return leaderboard
