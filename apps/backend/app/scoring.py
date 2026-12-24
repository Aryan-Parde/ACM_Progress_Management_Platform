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

    Only these staff records are exempt from the POTD component; a member
    flagged ``alsoMember`` keeps the full member formula."""
    return user.get("role") in ("mentor", "core") and not user.get("alsoMember")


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

    Members (1st-year POTD track included) use the weighted member formula.
    Mentors and Core records are scored without the POTD component, with
    rating weighted first, then solved volume, then consistency."""
    weights = _normalize_weights(raw_weights)
    raw_metrics: List[Dict[str, Any]] = []

    for item in inputs:
        user = item["user"]
        staff = is_staff_member(user)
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

        problem_raw = math.log1p(difficulty_weighted) * 12.0 + recent_growth * 0.9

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
                "isStaff": staff,
                "totalSolved": total_solved,
                "weightedSolved": round(difficulty_weighted),
                "weightedSolvedRaw": difficulty_weighted,
                "contestPeakNorm": peak_norm,
                "bestRating": best_rating,
                "contestsAttended": contests_attended,
                "potdsVerified": verified_count,
                "currentStreak": current_streak,
                "activeDays": active_days,
                "improvementDelta": improvement_delta,
                "problemRaw": problem_raw,
                "contestRaw": contest_raw,
                "consistencyRaw": consistency_raw,
                "potdRaw": potd_raw,
            }
        )

    max_problem = max([1.0] + [m["problemRaw"] for m in raw_metrics])
    max_contest = max([1.0] + [m["contestRaw"] for m in raw_metrics])
    max_weighted_solved = max([1.0] + [m["weightedSolvedRaw"] for m in raw_metrics])

    results: Dict[str, Dict[str, Any]] = {}
    for m in raw_metrics:
        if m["isStaff"]:
            # Staff leaderboard formula: no POTD (a member/1st-year duty) and
            # rating-first priority, then solved volume, then consistency.
            # Rating strength stays on its absolute 0-100 normalization while
            # solved volume is scaled against the club's top solver, so a
            # long-standing staff profile cannot be beaten by a recent joiner's
            # snapshot "growth" bonus the way member P can.
            p_val = _clamp_100((m["weightedSolvedRaw"] / max_weighted_solved) * 100.0)
            c_val = _clamp_100(m["contestPeakNorm"])
            d_val = _clamp_100(m["consistencyRaw"])
            acm_score = _clamp_100(
                STAFF_SCORING_WEIGHTS["contest"] * c_val
                + STAFF_SCORING_WEIGHTS["problemSolving"] * p_val
                + STAFF_SCORING_WEIGHTS["consistency"] * d_val
            )
            results[m["memberId"]] = {
                "memberId": m["memberId"],
                "P": p_val,
                "C": c_val,
                "D": d_val,
                "A": None,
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
            continue

        p_val = _clamp_100((m["problemRaw"] / max_problem) * 100.0)
        c_val = _clamp_100(
            (m["contestRaw"] / max(70.0, max_contest)) * 100.0
            if m["contestRaw"] > 0
            else 0.0
        )
        d_val = _clamp_100(m["consistencyRaw"])
        a_val = _clamp_100(m["potdRaw"])

        acm_score = _clamp_100(
            weights["problemSolving"] * p_val
            + weights["contest"] * c_val
            + weights["consistency"] * d_val
            + weights["potdParticipation"] * a_val
        )

        results[m["memberId"]] = {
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

    return results
