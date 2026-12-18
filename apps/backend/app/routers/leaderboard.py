from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from ..dependencies import AppState, AuthContext, get_state, require_roles
from ..services.leaderboard_service import normalize_year_filter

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
    auth: AuthContext = Depends(require_roles("core", "mentor")),
    state: AppState = Depends(get_state),
):
    effective_year = year
    include_mentees_of = None
    if auth.role == "mentor":
        # Mentors see 1st years plus their own mentees.
        include_mentees_of = auth.user_id
        if year is not None and year.strip() != "":
            if normalize_year_filter(year) != "1st":
                raise HTTPException(
                    status_code=403,
                    detail="Mentors only have access to the 1st year leaderboard",
                )
        effective_year = "1st"

    lb_type = type if type in VALID_TYPES else "acm-overall"
    sort_by = "solved" if sortBy == "solved" else "rating"
    return await state.leaderboard_service.get_leaderboard(
        lb_type,
        mentorId,
        sort_by=sort_by,
        year_filter=effective_year,
        include_mentees_of=include_mentees_of,
    )
