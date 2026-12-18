from __future__ import annotations

import asyncio
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse

from ..dependencies import (
    AppState,
    AuthContext,
    get_current_auth,
    get_state,
    require_roles,
)
from ..models import AssignMentorRequest, FeedbackRequest

router = APIRouter(prefix="/api/mentors", tags=["mentors"])


@router.get("")
async def list_mentors(
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    mentors, members = await asyncio.gather(
        state.repo.get_mentors(), state.repo.get_members()
    )
    # Core sees every mentor; a mentor sees only themself and a mentee only
    # their own mentor, so nobody can look up other mentors' details.
    if auth.role == "mentor":
        mentors = [m for m in mentors if m["id"] == auth.user_id]
    elif auth.role == "member":
        mentors = [m for m in mentors if m["id"] == auth.user.get("mentorId")]
    enriched = [
        {
            **mentor,
            "assignedCount": sum(
                1
                for m in members
                if m.get("mentorId") == mentor["id"] and m.get("status") == "active"
            ),
        }
        for mentor in mentors
    ]
    return {"mentors": enriched}


@router.get("/{mentor_id}/members")
async def get_mentor_members(
    mentor_id: str,
    auth: AuthContext = Depends(require_roles("core", "mentor")),
    state: AppState = Depends(get_state),
):
    if auth.role == "mentor" and auth.user_id != mentor_id:
        raise HTTPException(
            status_code=403,
            detail="Mentors can only view their own assigned members",
        )
    all_members, profiles_map, subs_map = await asyncio.gather(
        state.repo.get_members(),
        state.repo.get_all_cp_profiles_map(),
        state.repo.get_all_submissions_by_member(),
    )
    members = [m for m in all_members if m.get("mentorId") == mentor_id]
    return {
        "members": [
            {
                **m,
                "cpProfile": profiles_map.get(m["id"]),
                "submissions": subs_map.get(m["id"], []),
            }
            for m in members
        ]
    }


@router.post("/assign")
async def assign_mentor(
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
        "mentors.assign",
        "assignment",
        body.memberId,
        {"mentorId": body.mentorId, "reason": body.reason},
    )
    return {"assignment": assignment}


@router.get("/assignments/history")
async def assignment_history(
    _auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    return {"history": await state.repo.get_assignment_history()}


@router.post("/feedback")
async def create_feedback(
    body: FeedbackRequest,
    auth: AuthContext = Depends(require_roles("mentor", "core")),
    state: AppState = Depends(get_state),
):
    member = await state.repo.get_member_by_id(body.memberId)
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    if auth.role == "mentor" and member.get("mentorId") != auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="Mentors can only give feedback to their assigned members",
        )

    fb = {
        "id": f"fb-{uuid.uuid4().hex[:8]}",
        "memberId": body.memberId,
        "mentorId": auth.user_id,
        "mentorName": auth.user["name"],
        "message": body.message,
        "focusTopics": body.focusTopics,
        "createdAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    }
    await state.repo.add_mentor_feedback(fb)
    await state.repo.create_notification(
        {
            "recipientId": body.memberId,
            "type": "announcement",
            "title": "New Mentor Feedback",
            "message": f"{auth.user['name']} left feedback on your progress.",
            "link": "/progress",
        }
    )
    await state.audit.log(auth.user, "mentors.feedback", "member", body.memberId)
    return JSONResponse(status_code=201, content={"feedback": fb})


@router.get("/feedback/{member_id}")
async def list_feedback(
    member_id: str,
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    member = await state.repo.get_member_by_id(member_id)
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    if auth.role == "member" and auth.user_id != member_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    if (
        auth.role == "mentor"
        and auth.user_id != member_id
        and member.get("mentorId") != auth.user_id
    ):
        raise HTTPException(status_code=403, detail="Forbidden")
    return {"feedback": await state.repo.get_member_feedback(member_id)}
