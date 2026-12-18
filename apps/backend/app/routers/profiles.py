from __future__ import annotations

import asyncio
import math
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse

from ..dependencies import (
    AppState,
    AuthContext,
    get_current_auth,
    get_state,
    require_roles,
)
from ..models import ConnectProfilesRequest, ReviewProfileRequest
from ..scoring import is_submission_verified

router = APIRouter(prefix="/api/profiles", tags=["profiles"])

MANUAL_SYNC_COOLDOWN_MS = 10 * 60 * 1000


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


# Every platform a member can link. Only leetcode/codeforces/codechef are
# synced for stats; the rest are stored as profile links.
PLATFORM_KEYS = (
    "github",
    "tensortonic",
    "kaggle",
    "leetcode",
    "codestudio",
    "geeksforgeeks",
    "interviewbit",
    "codechef",
    "codeforces",
    "hackerrank",
    "hackerearth",
    "atcoder",
    "algomaster",
)


def _normalize_handles(handles: Dict[str, Any]) -> Dict[str, Optional[str]]:
    def clean(val: Optional[str]) -> Optional[str]:
        if not isinstance(val, str):
            return None
        trimmed = val.strip()
        return trimmed if trimmed else None

    return {key: clean(handles.get(key)) for key in PLATFORM_KEYS}


def _handles_equal(a: Dict[str, Any], b: Dict[str, Any]) -> bool:
    return all((a.get(k) or "") == (b.get(k) or "") for k in PLATFORM_KEYS)


@router.post("/connect")
async def connect_profiles(
    body: ConnectProfilesRequest,
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    target_profile = await state.repo.get_member_by_id(auth.user_id)
    if not target_profile:
        user_rec = await state.repo.get_user_by_id(auth.user_id)
        if not user_rec or auth.role not in ("member", "mentor", "core"):
            raise HTTPException(
                status_code=400, detail="Only member/mentor accounts connect CP profiles"
            )
        target_profile = user_rec

    current_platforms = _normalize_handles(target_profile.get("platforms") or {})
    # Links are submitted one at a time, so build on the changes already waiting
    # for approval; saving a new request replaces the pending one.
    pending_req = next(
        (
            r
            for r in await state.repo.get_profile_change_requests()
            if r.get("userId") == auth.user_id and r.get("status") == "pending"
        ),
        None,
    )
    base_platforms = dict(current_platforms)
    if pending_req and auth.role != "core":
        before = _normalize_handles(pending_req.get("currentPlatforms") or {})
        wanted = _normalize_handles(pending_req.get("requestedPlatforms") or {})
        base_platforms.update({k: v for k, v in wanted.items() if v != before[k]})

    requested_platforms = _normalize_handles(
        {
            key: (
                getattr(body, key)
                if getattr(body, key, None) is not None
                else base_platforms.get(key)
            )
            for key in PLATFORM_KEYS
        }
    )
    # A handle never contains '/' or ':' — such a value is a URL that wasn't
    # turned into a handle, and saving it would break the profile link.
    bad = [k for k, v in requested_platforms.items() if v and ("/" in v or ":" in v)]
    if bad:
        raise HTTPException(
            status_code=400,
            detail=f"Enter a username or a profile URL for: {', '.join(bad)}",
        )

    if _handles_equal(current_platforms, requested_platforms):
        if pending_req:
            # The member undid their only pending change: nothing left to approve.
            await state.repo.delete_pending_profile_change_request(
                pending_req["id"], auth.user_id
            )
        return {
            "changed": False,
            "pendingApproval": False,
            "platforms": current_platforms,
        }

    if auth.role == "core":
        cores = await state.repo.get_core_users()
        if any(c.get("id") == auth.user_id for c in cores):
            updated_cores = [
                {**c, "platforms": requested_platforms}
                if c.get("id") == auth.user_id
                else c
                for c in cores
            ]
            await state.repo.save_core_users(updated_cores)
        existing_member = await state.repo.get_member_by_id(auth.user_id)
        if existing_member:
            await state.repo.save_member(
                {**existing_member, "platforms": requested_platforms}
            )
        sync_result = await state.sync_service.sync_member(auth.user_id)
        await state.audit.log(
            auth.user, "profiles.connect", "core", auth.user_id, requested_platforms
        )
        return {
            "platforms": requested_platforms,
            "syncResult": sync_result,
            "pendingApproval": False,
        }

    approver_role = (
        "core" if auth.role == "mentor" or not target_profile.get("mentorId") else "mentor"
    )
    approver_mentor_id = (
        target_profile.get("mentorId") if approver_role == "mentor" else None
    )

    reasons = [(pending_req or {}).get("reason"), body.reason]
    change_req = {
        "id": f"pcr-{uuid.uuid4().hex[:8]}",
        "userId": auth.user_id,
        "userName": target_profile["name"],
        "userRole": auth.role,
        "currentPlatforms": current_platforms,
        "requestedPlatforms": requested_platforms,
        "approverRole": approver_role,
        "approverMentorId": approver_mentor_id,
        "reason": "; ".join(dict.fromkeys(r for r in reasons if r)) or None,
        "status": "pending",
        "requestedAt": _utc_now_iso(),
    }
    await state.repo.save_profile_change_request(change_req)

    if approver_role == "mentor" and approver_mentor_id:
        await state.repo.create_notification(
            {
                "recipientId": approver_mentor_id,
                "type": "announcement",
                "title": "Profile Change Request",
                "message": (
                    f"{target_profile['name']} requested permission to update CP profile handles."
                ),
                "link": "/my-members",
            }
        )
    else:
        core_users = await state.repo.get_core_users()
        await asyncio.gather(
            *(
                state.repo.create_notification(
                    {
                        "recipientId": c["id"],
                        "type": "announcement",
                        "title": "Mentor Profile Change Request",
                        "message": (
                            f"{target_profile['name']} ({auth.role}) requested ACM Core approval "
                            "to update CP profile handles."
                        ),
                        "link": "/mentors-admin",
                    }
                )
                for c in core_users
            )
        )

    await state.audit.log(
        auth.user,
        "profiles.change_requested",
        auth.role,
        auth.user_id,
        {
            "requestId": change_req["id"],
            "approverRole": approver_role,
            "approverMentorId": approver_mentor_id,
            "requestedPlatforms": requested_platforms,
        },
    )
    return JSONResponse(
        status_code=202,
        content={
            "pendingApproval": True,
            "request": change_req,
            "platforms": current_platforms,
        },
    )


@router.get("/change-requests")
async def list_change_requests(
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    all_reqs = await state.repo.get_profile_change_requests()
    my_requests = [r for r in all_reqs if r.get("userId") == auth.user_id]
    pending_approvals: List[Dict[str, Any]] = []
    history: List[Dict[str, Any]] = []

    if auth.role == "mentor":
        pending_approvals = [
            r
            for r in all_reqs
            if r.get("status") == "pending"
            and r.get("approverRole") == "mentor"
            and r.get("approverMentorId") == auth.user_id
            and r.get("userId") != auth.user_id
        ]
        history = [
            r
            for r in all_reqs
            if r.get("status") != "pending"
            and r.get("approverRole") == "mentor"
            and r.get("approverMentorId") == auth.user_id
        ]
    elif auth.role == "core":
        pending_approvals = [
            r
            for r in all_reqs
            if r.get("status") == "pending" and r.get("approverRole") == "core"
        ]
        history = [r for r in all_reqs if r.get("status") != "pending"]

    return {
        "myRequests": my_requests,
        "pendingApprovals": pending_approvals,
        "history": history,
    }


@router.post("/change-requests/{request_id}/review")
async def review_change_request(
    request_id: str,
    body: ReviewProfileRequest,
    auth: AuthContext = Depends(require_roles("mentor", "core")),
    state: AppState = Depends(get_state),
):
    all_reqs = await state.repo.get_profile_change_requests()
    item = next((r for r in all_reqs if r.get("id") == request_id), None)
    if not item:
        raise HTTPException(status_code=404, detail="Profile change request not found")
    if item.get("status") != "pending":
        raise HTTPException(status_code=409, detail="Request has already been reviewed")
    if item.get("userId") == auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="You cannot approve or reject your own profile change request",
        )

    if item.get("approverRole") == "mentor":
        if auth.role != "mentor" or item.get("approverMentorId") != auth.user_id:
            raise HTTPException(
                status_code=403,
                detail="Only the assigned mentor can approve this member profile change",
            )
    elif auth.role != "core":
        raise HTTPException(
            status_code=403,
            detail="ACM Core approval is required for mentor profile changes",
        )

    sync_result = None
    if body.decision == "approved":
        target_member = await state.repo.get_member_by_id(item["userId"])
        if not target_member:
            fallback = await state.repo.get_user_by_id(item["userId"])
            if not fallback:
                raise HTTPException(status_code=404, detail="Target user not found")
            target_member = {
                **fallback,
                "alsoMember": (
                    True if fallback.get("role") == "mentor" else fallback.get("alsoMember")
                ),
            }
        await state.repo.save_member(
            {
                **target_member,
                "platforms": _normalize_handles(item.get("requestedPlatforms") or {}),
            }
        )
        sync_result = await state.sync_service.sync_member(item["userId"])

    updated = await state.repo.update_profile_change_request(
        item["id"],
        {
            "status": body.decision,
            "reviewedAt": _utc_now_iso(),
            "reviewedBy": auth.user_id,
            "reviewedByName": auth.user["name"],
            "reviewerComment": body.comment or None,
        },
    )

    msg = (
        f"{auth.user['name']} approved your CP profile handle update and synced your stats."
        if body.decision == "approved"
        else f"{auth.user['name']} rejected your CP profile handle update"
        + (f": {body.comment}" if body.comment else ".")
    )
    await state.repo.create_notification(
        {
            "recipientId": item["userId"],
            "type": "announcement",
            "title": (
                "Profile Change Approved"
                if body.decision == "approved"
                else "Profile Change Rejected"
            ),
            "message": msg,
            "link": "/profiles",
        }
    )
    await state.audit.log(
        auth.user,
        f"profiles.change_{body.decision}",
        item["userRole"],
        item["userId"],
        {"requestId": item["id"], "comment": body.comment},
    )
    return {"request": updated, "syncResult": sync_result}


@router.delete("/change-requests/{request_id}")
async def cancel_change_request(
    request_id: str,
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    deleted = await state.repo.delete_pending_profile_change_request(
        request_id, auth.user_id
    )
    if not deleted:
        raise HTTPException(status_code=404, detail="Pending request not found")
    return {"ok": True}


@router.get("/{target_id}")
async def get_profile(
    target_id: str,
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    member = await state.repo.get_member_by_id(target_id)
    if not member and (auth.user_id == target_id or auth.role == "core"):
        # Core/mentor accounts without a student member record can still view self-profiles.
        member = await state.repo.get_user_by_id(target_id)
    if not member:
        raise HTTPException(status_code=404, detail="Member profile not found")

    if auth.role == "member" and auth.user_id != target_id:
        raise HTTPException(status_code=403, detail="You can only view your own profile")
    if (
        auth.role == "mentor"
        and auth.user_id != target_id
        and member.get("mentorId") != auth.user_id
    ):
        raise HTTPException(
            status_code=403, detail="Cannot view unassigned member profile"
        )

    cp_profile, submissions, contests, feedback, mentors = await asyncio.gather(
        state.repo.get_cp_profile(target_id),
        state.repo.get_member_submissions(target_id),
        state.repo.get_contests(target_id),
        state.repo.get_member_feedback(target_id),
        state.repo.get_mentors(),
    )
    mentor = (
        next((m for m in mentors if m["id"] == member.get("mentorId")), None)
        if member.get("mentorId")
        else None
    )
    return {
        "member": member,
        "mentor": mentor,
        "cpProfile": cp_profile,
        "acmStats": {
            "potdsSubmitted": len(submissions),
            "potdsVerified": sum(1 for s in submissions if is_submission_verified(s)),
        },
        "contests": contests,
        "submissions": submissions,
        "feedback": feedback,
    }


@router.get("/{target_id}/stats")
async def get_profile_stats(
    target_id: str,
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    member = await state.repo.get_member_by_id(target_id)
    if not member and (auth.user_id == target_id or auth.role == "core"):
        member = await state.repo.get_user_by_id(target_id)
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    if auth.role == "member" and auth.user_id != target_id:
        raise HTTPException(status_code=403, detail="You can only view your own profile")
    if (
        auth.role == "mentor"
        and auth.user_id != target_id
        and member.get("mentorId") != auth.user_id
    ):
        raise HTTPException(status_code=403, detail="Forbidden")

    cp_profile, snapshots, contests = await asyncio.gather(
        state.repo.get_cp_profile(target_id),
        state.repo.get_member_snapshots(target_id),
        state.repo.get_contests(target_id),
    )
    return {"cpProfile": cp_profile, "snapshots": snapshots, "contests": contests}


@router.post("/{target_id}/sync")
async def sync_member_profile(
    target_id: str,
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    if auth.role == "member" and auth.user_id != target_id:
        raise HTTPException(
            status_code=403, detail="Members can only sync their own profile"
        )
    member = await state.repo.get_member_by_id(target_id)
    if not member and (auth.user_id == target_id or auth.role == "core"):
        member = await state.repo.get_user_by_id(target_id)
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    if (
        auth.role == "mentor"
        and auth.user_id != target_id
        and member.get("mentorId") != auth.user_id
    ):
        raise HTTPException(status_code=403, detail="Forbidden")

    if auth.role == "member":
        prev_ms = state.last_manual_sync_ms.get(target_id)
        if state.redis_client and state.redis_client.enabled:
            raw_prev = await state.redis_client.get(
                state.redis_client.key("sync", "cd", target_id)
            )
            if raw_prev is not None:
                try:
                    prev_ms = float(raw_prev)
                except ValueError:
                    pass
        if prev_ms is not None:
            elapsed = time.time() * 1000.0 - prev_ms
            if 0 <= elapsed < MANUAL_SYNC_COOLDOWN_MS:
                retry_sec = math.ceil((MANUAL_SYNC_COOLDOWN_MS - elapsed) / 1000.0)
                mins, secs = divmod(retry_sec, 60)
                return JSONResponse(
                    status_code=429,
                    content={
                        "error": f"Sync cooldown active. Please wait {mins}m {secs:02d}s before syncing again.",
                        "retryAfterSeconds": retry_sec,
                    },
                )

    result = await state.sync_service.sync_member(target_id)
    if auth.role == "member":
        now_ms = time.time() * 1000.0
        state.last_manual_sync_ms[target_id] = now_ms
        if state.redis_client and state.redis_client.enabled:
            await state.redis_client.set(
                state.redis_client.key("sync", "cd", target_id),
                str(now_ms),
                ex=int(MANUAL_SYNC_COOLDOWN_MS / 1000),
            )
    await state.audit.log(
        auth.user, "profiles.sync", "member", target_id, {"success": result["success"]}
    )
    return result
