from __future__ import annotations

import asyncio
from typing import Optional

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse

from ..dependencies import (
    AppState,
    AuthContext,
    get_current_auth,
    get_state,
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
        {**n, "read": auth.user_id in (n.get("readBy") or [])} for n in items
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
    await state.repo.mark_notification_read(notif_id, auth.user_id)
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
    notif = await state.repo.create_notification(
        {
            "recipientId": body.recipientId,
            "type": "announcement",
            "title": body.title,
            "message": body.message,
        }
    )
    await state.audit.log(
        auth.user,
        "notifications.announce",
        "notification",
        notif["id"],
        {"recipientId": body.recipientId},
    )
    return JSONResponse(status_code=201, content={"notification": notif})


@achieve_router.get("")
async def list_achievements(
    memberId: Optional[str] = Query(None),
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    target_id = memberId or auth.user_id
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
