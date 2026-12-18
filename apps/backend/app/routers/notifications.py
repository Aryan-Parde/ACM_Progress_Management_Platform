from __future__ import annotations

import asyncio
from typing import Optional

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
from ..models import AnnounceRequest

notif_router = APIRouter(prefix="/api/notifications", tags=["notifications"])
achieve_router = APIRouter(prefix="/api/achievements", tags=["achievements"])


@notif_router.get("")
async def list_notifications(
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    items = await state.repo.get_notifications(auth.user_id)
    enriched = [
        {
            **{k: v for k, v in n.items() if k != "readBy"},
            "read": auth.user_id in (n.get("readBy") or []),
        }
        for n in items
    ]
    return {
        "notifications": enriched,
        "unreadCount": sum(1 for n in enriched if not n["read"]),
    }


@notif_router.patch("/{notif_id}/read")
async def mark_read(
    notif_id: str,
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    updated = await state.repo.mark_notification_read(notif_id, auth.user_id)
    if not updated:
        raise HTTPException(status_code=404, detail="Notification not found")
    return {"ok": True}


@notif_router.post("/read-all")
async def mark_all_read(
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    await state.repo.mark_all_notifications_read(auth.user_id)
    return {"ok": True}


@notif_router.post("/announce")
async def announce(
    body: AnnounceRequest,
    auth: AuthContext = Depends(require_roles("core", "mentor")),
    state: AppState = Depends(get_state),
):
    recipient_id = body.recipientId.strip()
    if recipient_id == "all":
        if not is_main_admin(auth.user):
            raise HTTPException(
                status_code=403,
                detail="Only the main ACM administrator account can broadcast notices to all club members",
            )
    else:
        target_user = await state.repo.get_user_by_id(recipient_id)
        if not target_user:
            raise HTTPException(status_code=404, detail="Recipient user not found")
        if auth.role == "mentor" and target_user.get("mentorId") != auth.user_id:
            raise HTTPException(
                status_code=403,
                detail="Mentors can only send announcements to their assigned mentees",
            )

    notif = await state.repo.create_notification(
        {
            "recipientId": recipient_id,
            "type": "announcement",
            "title": body.title,
            "message": body.message,
            "postedBy": auth.user.get("name") or auth.user_id,
            "postedById": auth.user_id,
        }
    )
    await state.audit.log(
        auth.user,
        "notifications.announce",
        "notification",
        notif["id"],
        {"recipientId": recipient_id},
    )
    return JSONResponse(status_code=201, content={"notification": notif})


@achieve_router.get("")
async def list_achievements(
    memberId: Optional[str] = Query(None),
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    target_id = memberId or auth.user_id
    if auth.role == "member" and target_id != auth.user_id:
        raise HTTPException(
            status_code=403, detail="You can only view your own achievements"
        )
    if auth.role == "mentor" and target_id != auth.user_id:
        target_member = await state.repo.get_member_by_id(target_id)
        if not target_member or target_member.get("mentorId") != auth.user_id:
            raise HTTPException(
                status_code=403,
                detail="Mentors can only view achievements of their assigned mentees",
            )
    definitions, unlocked = await asyncio.gather(
        state.repo.get_achievement_definitions(),
        state.repo.get_user_achievements(target_id),
    )
    unlocked_map = {u["achievementId"]: u for u in unlocked}
    return {
        "achievements": [
            {
                **d,
                "unlocked": d["id"] in unlocked_map,
                "unlockedAt": (unlocked_map.get(d["id"]) or {}).get("unlockedAt"),
            }
            for d in definitions
        ]
    }
