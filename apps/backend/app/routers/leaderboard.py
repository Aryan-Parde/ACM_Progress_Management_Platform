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


# Which years each role may see. "All" for a role means these years together;
# Core's "All" means everyone, whatever their year.
YEARS_BY_ROLE = {
    "core": ("1st", "2nd", "3rd", "4th"),
    "mentor": ("1st", "2nd"),
    "member": ("1st",),
}
_YEAR_NAMES = {"1st": "1st year", "2nd": "2nd year", "3rd": "3rd year", "4th": "4th year"}


@router.get("")
async def get_leaderboard(
    type: str = Query("acm-overall"),
    mentorId: Optional[str] = Query(None),
    sortBy: Optional[str] = Query("rating"),
    year: Optional[str] = Query(None),
    auth: AuthContext = Depends(require_roles("core", "mentor", "member")),
    state: AppState = Depends(get_state),
):
    allowed = YEARS_BY_ROLE[auth.role]
    requested = normalize_year_filter(year)
    if requested is not None and requested not in allowed:
        names = " and ".join(_YEAR_NAMES[y] for y in allowed)
        raise HTTPException(
            status_code=403,
            detail=f"You can only view the {names} leaderboard",
        )

    years = None
    include_mentees_of = None
    if requested is not None:
        years = (requested,)
    elif auth.role != "core":
        years = allowed
        if auth.role == "mentor":
            # The combined view also keeps the mentor's own mentees.
            include_mentees_of = auth.user_id

    lb_type = type if type in VALID_TYPES else "acm-overall"
    sort_by = "solved" if sortBy == "solved" else "rating"
    return await state.leaderboard_service.get_leaderboard(
        lb_type,
        mentorId if auth.role == "core" else None,
        sort_by=sort_by,
        years=years,
        include_mentees_of=include_mentees_of,
    )
