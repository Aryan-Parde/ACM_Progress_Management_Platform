from __future__ import annotations

import math
from typing import Any, Dict, List, Optional

from .models import DEFAULT_SCORING_WEIGHTS, STAFF_SCORING_WEIGHTS
from .streaks import current_streak as profile_streak


def _clamp_100(value: float) -> float:
    if not math.isfinite(value):
        return 0.0
    return max(0.0, min(100.0, round(value * 100.0) / 100.0))


def is_submission_verified(sub: Dict[str, Any]) -> bool:
    """Return True if verified manually or auto-verified via accepted platform sync."""
    return sub.get("status") == "Verified" or (
        bool(sub.get("autoDetected")) and sub.get("status") == "Submitted"
    )


def is_staff_member(user: Dict[str, Any]) -> bool:
    """Mentors and Core who are not simultaneously club members.

    Pure staff records never solve the club POTD. A member promoted to
    mentor/core keeps ``alsoMember`` and is still a member first."""
    return user.get("role") in ("mentor", "core") and not user.get("alsoMember")


def potd_applies_to(user: Dict[str, Any], year_of_study: Any = None) -> bool:
    """Whether the ACM POTD component applies to this leaderboard row.

    The POTD track is a 1st-year duty. It therefore applies to member rows
    (including promoted student mentors/core flagged ``alsoMember``) only
    while they are 1st years, and never to pure Mentor/Core records. Rows
    without a year default to the 1st-year rule, matching how the leaderboard
    resolves unknown mentee years."""
    if is_staff_member(user):
        return False
    year = str(year_of_study or "").strip().lower()
    return year in ("", "1st", "1", "first", "1st year", "first year", "fy")


def _normalize_weights(raw: Optional[Dict[str, float]]) -> Dict[str, float]:
    w = raw or DEFAULT_SCORING_WEIGHTS
    vals = []
    for k in ("problemSolving", "contest", "consistency", "potdParticipation"):
        try:
            v = float(w.get(k, DEFAULT_SCORING_WEIGHTS[k]))
        except (TypeError, ValueError):
            return dict(DEFAULT_SCORING_WEIGHTS)
        if not math.isfinite(v) or v < 0:
            return dict(DEFAULT_SCORING_WEIGHTS)
        vals.append(v)
    ps, ct, co, pp = vals
    total = ps + ct + co + pp
    if not math.isfinite(total) or total <= 0:
        return dict(DEFAULT_SCORING_WEIGHTS)
    return {
        "problemSolving": ps / total,
        "contest": ct / total,
        "consistency": co / total,
        "potdParticipation": pp / total,
    }


def compute_club_scores(
    inputs: List[Dict[str, Any]],
    raw_weights: Optional[Dict[str, float]] = None,
) -> Dict[str, Dict[str, Any]]:
    """Computes normalized 0-100 P, C, D, A components and overall ACM score.

    Every row shares the same explainable component scales: P is
    difficulty-weighted solved volume scaled against the club's top solver
    (no log compression and no snapshot growth bonus), C is the absolute
    normalized contest rating strength plus an attendance bonus, D is the
    streak/active-days scale. The POTD component A exists only for rows the
    POTD track applies to (1st-year member rows); those use the member
    weights (0.35P + 0.25C + 0.25D + 0.15A). Every other row — Mentor/Core
    staff and 2nd/3rd/4th-year members — is scored without POTD with rating
    first, then solved volume, then consistency (0.5C + 0.3P + 0.2D)."""
    weights = _normalize_weights(raw_weights)
    raw_metrics: List[Dict[str, Any]] = []

    for item in inputs:
        user = item["user"]
        potd_row = potd_applies_to(user, item.get("yearOfStudy"))
        profile = item.get("profile") or {}
        lc = profile.get("leetcode") or {}
        cf = profile.get("codeforces") or {}
        cc = profile.get("codechef") or {}

        lc_solved = int(lc.get("totalSolved") or 0)
        cf_solved = int(cf.get("solvedCount") or 0)
        cc_solved = int(cc.get("solvedCount") or 0)
        total_solved = lc_solved + cf_solved + cc_solved

        difficulty_weighted = (
            (
                int(lc.get("easySolved") or 0) * 1.0
                + int(lc.get("mediumSolved") or 0) * 2.0
                + int(lc.get("hardSolved") or 0) * 3.5
            )
            if lc
            else 0.0
        ) + cf_solved * 1.8 + cc_solved * 1.4

        snapshots = sorted(
            list(item.get("snapshots") or []),
            key=lambda s: str(s.get("date", "")),
        )
        earliest = snapshots[0] if snapshots else None
        latest = snapshots[-1] if snapshots else None
        recent_growth = (
            max(
                0,
                int(latest.get("totalSolvedAllPlatforms") or 0)
                - int(earliest.get("totalSolvedAllPlatforms") or 0),
            )
            if earliest and latest
            else 0
        )

        lc_rating = float(lc.get("contestRating") or 0)
        cf_rating = float(cf.get("rating") or 0)
        cc_rating = float(cc.get("rating") or 0)
        best_rating = int(max(lc_rating, cf_rating, cc_rating))
        contests_attended = int(lc.get("contestsAttended") or 0)

        norm_lc = ((lc_rating - 1200.0) / 1000.0) * 100.0 if lc_rating > 0 else 0.0
        norm_cf = ((cf_rating - 800.0) / 1200.0) * 100.0 if cf_rating > 0 else 0.0
        norm_cc = ((cc_rating - 1200.0) / 1000.0) * 100.0 if cc_rating > 0 else 0.0
        peak_norm = max(0.0, norm_lc, norm_cf, norm_cc)
        contest_raw = peak_norm * 0.75 + min(25.0, contests_attended * 1.5)

        active_days = int(lc.get("activeDays") or 0)
        current_streak = profile_streak(profile)
        consistency_raw = min(100.0, current_streak * 2.5 + active_days * 0.45)

        submissions = item.get("submissions") or []
        verified_count = sum(1 for s in submissions if is_submission_verified(s))
        late_count = sum(1 for s in submissions if s.get("status") == "Late")
        denom = max(1, int(item.get("totalPublishedPotds") or 0))
        potd_raw = min(100.0, ((verified_count + late_count * 0.5) / denom) * 100.0)

        improvement_delta = (
            round(
                (float(latest.get("acmScore") or 0) - float(earliest.get("acmScore") or 0))
                * 10.0
            )
            / 10.0
            + recent_growth
            if earliest and latest
            else recent_growth
        )

        raw_metrics.append(
            {
                "memberId": user["id"],
                "potdRow": potd_row,
                "totalSolved": total_solved,
                "weightedSolved": round(difficulty_weighted),
                "weightedSolvedRaw": difficulty_weighted,
                "contestRaw": contest_raw,
                "bestRating": best_rating,
                "contestsAttended": contests_attended,
                "potdsVerified": verified_count,
                "currentStreak": current_streak,
                "activeDays": active_days,
                "improvementDelta": improvement_delta,
                "consistencyRaw": consistency_raw,
                "potdRaw": potd_raw,
            }
        )

    max_weighted_solved = max([1.0] + [m["weightedSolvedRaw"] for m in raw_metrics])

    def _row_payload(
        m: Dict[str, Any],
        p_val: float,
        c_val: float,
        d_val: float,
        a_val: Optional[float],
        acm_score: float,
    ) -> Dict[str, Any]:
        return {
            "memberId": m["memberId"],
            "P": p_val,
            "C": c_val,
            "D": d_val,
            "A": a_val,
            "acmScore": acm_score,
            "totalSolved": m["totalSolved"],
            "weightedSolved": m["weightedSolved"],
            "bestRating": m["bestRating"],
            "contestsAttended": m["contestsAttended"],
            "potdsVerified": m["potdsVerified"],
            "currentStreak": m["currentStreak"],
            "activeDays": m["activeDays"],
            "improvementDelta": m["improvementDelta"],
        }

    results: Dict[str, Dict[str, Any]] = {}
    for m in raw_metrics:
        # Uniform scales for every row: solved volume against the club top
        # solver, and contest strength on the absolute rating normalization.
        p_val = _clamp_100((m["weightedSolvedRaw"] / max_weighted_solved) * 100.0)
        c_val = _clamp_100(m["contestRaw"])
        d_val = _clamp_100(m["consistencyRaw"])

        if m["potdRow"]:
            a_val = _clamp_100(m["potdRaw"])
            acm_score = _clamp_100(
                weights["problemSolving"] * p_val
                + weights["contest"] * c_val
                + weights["consistency"] * d_val
                + weights["potdParticipation"] * a_val
            )
            results[m["memberId"]] = _row_payload(
                m, p_val, c_val, d_val, a_val, acm_score
            )
            continue

        # Rows with no POTD duty (Mentor/Core staff and senior members) are
        # ranked rating first, then solved volume, then consistency.
        acm_score = _clamp_100(
            STAFF_SCORING_WEIGHTS["contest"] * c_val
            + STAFF_SCORING_WEIGHTS["problemSolving"] * p_val
            + STAFF_SCORING_WEIGHTS["consistency"] * d_val
        )
        results[m["memberId"]] = _row_payload(m, p_val, c_val, d_val, None, acm_score)

    return results
