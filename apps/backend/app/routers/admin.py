from __future__ import annotations

import asyncio
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse, Response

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
    assignment = await state.repo.assign_member_to_mentor(
        body.memberId,
        body.mentorId,
        auth.user_id,
        body.semester,
        body.academicYear,
        body.reason,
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
    updated = {**current, **patch_dict}
    await state.repo.save_platform_settings(updated)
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
    new_batch = {"id": f"batch-{uuid.uuid4().hex[:8]}", **body.model_dump()}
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
    _auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    leaderboard = await state.leaderboard_service.get_leaderboard("acm-overall")
    if format == "csv":
        header = (
            "rank,memberId,name,branch,academicYear,mentorName,acmScore,"
            "leetcodeRating,leetcodeSolved,codeforcesRating,codeforcesSolved,"
            "codechefRating,potdsVerified"
        )
        rows = [
            f"{e['rank']},{e['memberId']},\"{e['name']}\",{e['branch']},"
            f"{e['academicYear']},\"{e.get('mentorName') or ''}\",{e['acmScore']},"
            f"{e.get('leetcodeRating') or ''},{e['leetcodeSolved']},"
            f"{e.get('codeforcesRating') or ''},{e['codeforcesSolved']},"
            f"{e.get('codechefRating') or ''},{e['potdsVerified']}"
            for e in leaderboard["entries"]
        ]
        return Response(
            content="\n".join([header] + rows),
            media_type="text/csv",
            headers={
                "Content-Disposition": 'attachment; filename="acm-ascent-club-report.csv"'
            },
        )
    return leaderboard
