from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Query

from ..dependencies import AppState, AuthContext, get_state, require_roles

router = APIRouter(prefix="/api/leaderboard", tags=["leaderboard"])

VALID_TYPES = {
    "acm-overall",
    "leetcode",
    "codeforces",
    "codechef",
    "acm-potd",
    "most-improved",
    "most-consistent",
    "mentor-group",
}


@router.get("")
async def get_leaderboard(
    type: str = Query("acm-overall"),
    mentorId: Optional[str] = Query(None),
    sortBy: Optional[str] = Query("rating"),
    year: Optional[str] = Query(None),
    _auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    lb_type = type if type in VALID_TYPES else "acm-overall"
    sort_by = "solved" if sortBy == "solved" else "rating"
    return await state.leaderboard_service.get_leaderboard(
        lb_type, mentorId, sort_by=sort_by, year_filter=year
    )
