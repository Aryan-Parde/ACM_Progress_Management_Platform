from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response

from ..csv_utils import build_csv, sanitize_filename_part
from ..dependencies import (
    AppState,
    AuthContext,
    get_current_auth,
    get_state,
    require_roles,
)
from ..scoring import is_submission_verified
from ..services.leaderboard_service import normalize_year_filter, year_of_study
from ..streaks import active_dates, current_streak

router = APIRouter(prefix="/api/analytics", tags=["analytics"])

# Platforms whose stats are synced, with the field holding the handle they belong to.
SYNCED_PLATFORMS = {"leetcode": "username", "codeforces": "handle", "codechef": "username"}


def _norm(value: Any) -> str:
    return str(value or "").strip().lower()


def linked_stats(member: Dict[str, Any], cp: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Stats for the handles the member has linked now, and what still needs syncing.

    `needsSync` lists linked handles no sync has been attempted for yet. `syncFailed`
    lists those whose last sync failed, so callers don't retry them automatically.
    """
    platforms = member.get("platforms") or {}
    cp = cp or {}
    synced_handles = cp.get("handles") or {}
    stats: Dict[str, Dict[str, Any]] = {}
    needs_sync: List[str] = []
    sync_failed: List[str] = []
    for key, handle_field in SYNCED_PLATFORMS.items():
        handle = _norm(platforms.get(key))
        current = cp.get(key) or {}
        matches = bool(handle) and _norm(current.get(handle_field)) == handle
        stats[key] = current if matches else {}
        if not handle:
            continue
        if matches:
            if current.get("syncStatus") == "error":
                sync_failed.append(key)
        elif _norm(synced_handles.get(key)) == handle:
            sync_failed.append(key)
        else:
            needs_sync.append(key)
    return {"stats": stats, "needsSync": needs_sync, "syncFailed": sync_failed}


@router.get("/member/{member_id}")
async def get_member_analytics(
    member_id: str,
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    member = await state.repo.get_member_by_id(member_id)
    if not member and (auth.user_id == member_id or auth.role == "core"):
        # Core/mentor accounts without a member record can still inspect self analytics.
        member = await state.repo.get_user_by_id(member_id)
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

    (
        cp_profile,
        snapshots,
        submissions,
        potd_history,
        contests,
        feedback,
        achievements,
        all_achievements,
    ) = await asyncio.gather(
        state.repo.get_cp_profile(member_id),
        state.repo.get_member_snapshots(member_id),
        state.repo.get_member_submissions(member_id),
        state.repo.get_potd_history(),
        state.repo.get_contests(member_id),
        state.repo.get_member_feedback(member_id),
        state.repo.get_user_achievements(member_id),
        state.repo.get_achievement_definitions(),
    )

    published_count = sum(1 for p in potd_history if p.get("status") == "published")
    verified_count = sum(1 for s in submissions if is_submission_verified(s))
    def_map = {d["id"]: d for d in all_achievements}

    return {
        "member": member,
        "cpProfile": cp_profile,
        "snapshots": snapshots,
        "contests": contests,
        "feedback": feedback,
        "achievements": [
            {**ua, "definition": def_map.get(ua["achievementId"])}
            for ua in achievements
        ],
        "acmStats": {
            "totalPotdsPublished": published_count,
            "potdsCompleted": sum(
                1 for s in submissions if s.get("status") != "Rejected"
            ),
            "potdsVerified": verified_count,
            "completionPercentage": (
                round((verified_count / published_count) * 100)
                if published_count > 0
                else 0
            ),
            "currentStreak": current_streak(linked_stats(member, cp_profile)["stats"]),
        },
        "submissions": submissions,
    }


@router.get("/mentor/{mentor_id}")
async def get_mentor_analytics(
    mentor_id: str,
    auth: AuthContext = Depends(require_roles("core", "mentor")),
    state: AppState = Depends(get_state),
):
    if auth.role == "mentor" and auth.user_id != mentor_id:
        raise HTTPException(
            status_code=403, detail="Mentors can only view their own group"
        )

    members, potd_history, leaderboard, profiles_map, subs_map = await asyncio.gather(
        state.repo.get_members(),
        state.repo.get_potd_history(),
        state.leaderboard_service.get_leaderboard("acm-overall", mentor_id),
        state.repo.get_all_cp_profiles_map(),
        state.repo.get_all_submissions_by_member(),
    )

    group_members = [
        m
        for m in members
        if m.get("mentorId") == mentor_id and m.get("status") == "active"
    ]
    topic_totals: Dict[str, int] = {}
    total_group_solved = 0
    total_verified_potds = 0
    inactive_count = 0

    def summarize(m: Dict[str, Any]) -> Dict[str, Any]:
        nonlocal total_group_solved, total_verified_potds, inactive_count
        cp = profiles_map.get(m["id"])
        subs = subs_map.get(m["id"], [])
        linked = linked_stats(m, cp)
        lc = linked["stats"]["leetcode"]
        cf = linked["stats"]["codeforces"]
        cc = linked["stats"]["codechef"]
        solved = (
            int(lc.get("totalSolved") or 0)
            + int(cf.get("solvedCount") or 0)
            + int(cc.get("solvedCount") or 0)
        )
        total_group_solved += solved
        verified = sum(1 for s in subs if is_submission_verified(s))
        total_verified_potds += verified
        streak = current_streak(linked["stats"])
        if streak == 0 and not active_dates(linked["stats"]) and len(subs) == 0:
            inactive_count += 1

        for topic, cnt in (lc.get("topics") or {}).items():
            topic_totals[topic] = topic_totals.get(topic, 0) + int(cnt)
        for topic, cnt in (cf.get("topics") or {}).items():
            topic_totals[topic] = topic_totals.get(topic, 0) + int(cnt)

        return {
            "memberId": m["id"],
            "name": m["name"],
            "branch": m["branch"],
            "academicYear": m["academicYear"],
            "totalSolved": solved,
            "leetcodeRating": lc.get("contestRating"),
            "codeforcesRating": cf.get("rating"),
            "codechefRating": cc.get("rating"),
            "potdsVerified": verified,
            "currentStreak": streak,
            "pendingSubmissions": sum(
                1 for s in subs if s.get("status") in ("Submitted", "Late")
            ),
            "platforms": {k: v for k, v in (m.get("platforms") or {}).items() if v},
            "needsSync": linked["needsSync"],
            "syncFailed": linked["syncFailed"],
            "lastSyncedAt": (cp or {}).get("updatedAt"),
        }

    member_summaries = [summarize(m) for m in group_members]
    topic_breakdown = sorted(
        [{"topic": k, "count": v} for k, v in topic_totals.items()],
        key=lambda t: t["count"],
        reverse=True,
    )
    published_count = max(
        1, sum(1 for p in potd_history if p.get("status") == "published")
    )
    completion_pct = (
        round((total_verified_potds / (len(group_members) * published_count)) * 100)
        if group_members
        else 0
    )

    return {
        "mentorId": mentor_id,
        "overview": {
            "assignedCount": len(group_members),
            "activeMembers": len(group_members) - inactive_count,
            "inactiveMembers": inactive_count,
            "linkedCount": sum(1 for s in member_summaries if s["platforms"]),
            "potdCompletionPercentage": completion_pct,
            "totalGroupSolved": total_group_solved,
        },
        "topicBreakdown": topic_breakdown,
        "memberSummaries": member_summaries,
        "leaderboard": leaderboard["entries"],
    }


@router.get("/mentor/{mentor_id}/report")
async def get_mentor_report(
    mentor_id: str,
    format: Optional[str] = Query(None),
    auth: AuthContext = Depends(require_roles("core", "mentor")),
    state: AppState = Depends(get_state),
):
    if auth.role == "mentor" and auth.user_id != mentor_id:
        raise HTTPException(status_code=403, detail="Forbidden")

    all_members, profiles_map, subs_map = await asyncio.gather(
        state.repo.get_members(),
        state.repo.get_all_cp_profiles_map(),
        state.repo.get_all_submissions_by_member(),
    )
    members = [m for m in all_members if m.get("mentorId") == mentor_id]

    def build_row(m: Dict[str, Any]) -> Dict[str, Any]:
        cp = profiles_map.get(m["id"])
        subs = subs_map.get(m["id"], [])
        stats = linked_stats(m, cp)["stats"]
        return {
            "memberId": m["id"],
            "name": m["name"],
            "email": m["email"],
            "leetcodeSolved": stats["leetcode"].get("totalSolved", 0),
            "leetcodeRating": stats["leetcode"].get("contestRating") or "",
            "codeforcesRating": stats["codeforces"].get("rating") or "",
            "codechefRating": stats["codechef"].get("rating") or "",
            "potdsVerified": sum(1 for s in subs if is_submission_verified(s)),
        }

    rows = [build_row(m) for m in members]
    if format == "csv":
        await state.audit.log(
            auth.user,
            "analytics.export_mentor_report",
            "mentor",
            mentor_id,
            {"format": "csv"},
        )
        header = [
            "memberId",
            "name",
            "email",
            "leetcodeSolved",
            "leetcodeRating",
            "codeforcesRating",
            "codechefRating",
            "potdsVerified",
        ]
        csv_rows = [
            [
                r["memberId"],
                r["name"],
                r["email"],
                r["leetcodeSolved"],
                r["leetcodeRating"],
                r["codeforcesRating"],
                r["codechefRating"],
                r["potdsVerified"],
            ]
            for r in rows
        ]
        safe_mid = sanitize_filename_part(mentor_id, "mentor")
        return Response(
            content=build_csv(header, csv_rows),
            media_type="text/csv",
            headers={
                "Content-Disposition": f'attachment; filename="mentor-{safe_mid}-report.csv"'
            },
        )

    return {
        "mentorId": mentor_id,
        "generatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "rows": rows,
    }


@router.get("/club")
async def get_club_analytics(
    _auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    members, mentors, potds, all_subs, leaderboard = await asyncio.gather(
        state.repo.get_members(),
        state.repo.get_mentors(),
        state.repo.get_potd_history(),
        state.repo.get_all_submissions(),
        state.leaderboard_service.get_leaderboard("acm-overall"),
    )

    active_members = [m for m in members if m.get("status") == "active"]
    connected = sum(
        1
        for m in active_members
        if (m.get("platforms") or {}).get("leetcode")
        or (m.get("platforms") or {}).get("codeforces")
        or (m.get("platforms") or {}).get("codechef")
    )

    entries = leaderboard["entries"]
    mentor_analytics = []
    for mentor in mentors:
        group = [e for e in entries if e.get("mentorId") == mentor["id"]]
        count = len(group)
        avg_solved = (
            round(
                sum(
                    e["leetcodeSolved"] + e["codeforcesSolved"] + e["codechefSolved"]
                    for e in group
                )
                / count
            )
            if count > 0
            else 0
        )
        avg_score = (
            round((sum(e["acmScore"] for e in group) / count) * 10) / 10
            if count > 0
            else 0
        )
        mentor_analytics.append(
            {
                "mentorId": mentor["id"],
                "mentorName": mentor["name"],
                "memberCount": count,
                "avgProblemsSolved": avg_solved,
                "avgAcmScore": avg_score,
                "potdsVerified": sum(e["potdsVerified"] for e in group),
            }
        )

    avg_acm = (
        round((sum(e["acmScore"] for e in entries) / len(entries)) * 10) / 10
        if entries
        else 0
    )
    return {
        "overview": {
            "totalMembers": len(members),
            "activeMembers": len(active_members),
            "totalMentors": len(mentors),
            "totalPotdsPublished": sum(
                1 for p in potds if p.get("status") == "published"
            ),
            "verifiedCompletions": sum(
                1 for s in all_subs if is_submission_verified(s)
            ),
            "connectedAccounts": connected,
            "averageAcmScore": avg_acm,
        },
        "mentorAnalytics": mentor_analytics,
    }


@router.get("/contests/daily")
async def get_daily_contests(
    date: Optional[str] = Query(None),
    platform: Optional[str] = Query(None),
    scope: Optional[str] = Query("all"),
    year: Optional[str] = Query("all"),
    format: Optional[str] = Query(None),
    _auth: AuthContext = Depends(require_roles("core")),
    state: AppState = Depends(get_state),
):
    target_date = (date or datetime.now(timezone.utc).strftime("%Y-%m-%d")).strip()
    try:
        datetime.strptime(target_date, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format (expected YYYY-MM-DD)")
    members, mentors, cores, all_contests = await asyncio.gather(
        state.repo.get_members(),
        state.repo.get_mentors(),
        state.repo.get_core_users(),
        state.repo.get_contests(),
    )

    mentor_map = {m["id"]: m["name"] for m in mentors}
    mentor_ids = {m["id"] for m in mentors if m.get("status", "active") == "active"}

    people_by_id: Dict[str, Dict[str, Any]] = {}
    for m in members:
        if m.get("status") != "active":
            continue
        is_mentoring = bool(m.get("alsoMember"))
        is_mentor = m.get("role") == "mentor" or m["id"] in mentor_ids
        role_label = "Mentor" if (is_mentoring or is_mentor) else "Member"
        people_by_id[m["id"]] = {
            "id": m["id"],
            "name": m["name"],
            "branch": m.get("branch", "—"),
            "academicYear": m.get("academicYear", "—"),
            "year": m.get("year"),
            "enrollmentId": m.get("enrollmentId"),
            "mentorId": m.get("mentorId"),
            "platforms": m.get("platforms") or {},
            "isMember": m.get("role") == "member",
            "isMentoringMember": is_mentoring,
            "isMentor": is_mentor,
            "isCore": False,
            "roleLabel": role_label,
        }

    for mt in mentors:
        if mt.get("status", "active") != "active" or mt["id"] in people_by_id:
            continue
        people_by_id[mt["id"]] = {
            "id": mt["id"],
            "name": mt["name"],
            "branch": mt.get("branch", "—"),
            "academicYear": mt.get("academicYear", "—"),
            "year": mt.get("year"),
            "enrollmentId": mt.get("enrollmentId"),
            "mentorId": None,
            "platforms": mt.get("platforms") or {},
            "isMember": False,
            "isMentoringMember": False,
            "isMentor": True,
            "isCore": False,
            "roleLabel": "Mentor",
        }

    for c_user in cores:
        if c_user.get("status", "active") != "active" or c_user["id"] in people_by_id:
            continue
        people_by_id[c_user["id"]] = {
            "id": c_user["id"],
            "name": c_user["name"],
            "branch": c_user.get("branch", "—"),
            "academicYear": c_user.get("academicYear", "—"),
            "year": c_user.get("year"),
            "enrollmentId": c_user.get("enrollmentId"),
            "mentorId": None,
            "platforms": c_user.get("platforms") or {},
            "isMember": False,
            "isMentoringMember": False,
            "isMentor": False,
            "isCore": True,
            "roleLabel": "Core",
        }

    norm_scope = (scope or "all").strip().lower()
    norm_year = (year or "all").strip().lower()

    def _matches_scope(p: Dict[str, Any]) -> bool:
        if norm_scope == "members":
            return p["isMember"]
        if norm_scope in ("members-mentors", "mentoring-members"):
            return p["isMentoringMember"]
        if norm_scope == "mentors":
            return p["isMentor"]
        if norm_scope == "core":
            return p["isCore"]
        return True

    def _matches_year(p: Dict[str, Any]) -> bool:
        if norm_year == "all" or not norm_year:
            return True
        target = normalize_year_filter(norm_year)
        if target is None:
            return norm_year in str(p.get("academicYear") or "").lower()
        return (
            year_of_study(
                p.get("academicYear"),
                p["id"],
                p.get("enrollmentId"),
                year=p.get("year"),
            )
            == target
        )

    active_members = [
        p for p in people_by_id.values() if _matches_scope(p) and _matches_year(p)
    ]
    scoped_ids = {p["id"] for p in active_members}

    day_contests = [
        c
        for c in all_contests
        if c.get("date") == target_date
        and c.get("memberId") in scoped_ids
        and (not platform or c.get("platform") == platform)
    ]

    contests_by_member: Dict[str, List[Dict[str, Any]]] = {}
    contest_groups: Dict[str, Dict[str, Any]] = {}
    for c in day_contests:
        contests_by_member.setdefault(c["memberId"], []).append(c)
        c_key = f"{c['platform']}:{c['contestId']}"
        grp = contest_groups.setdefault(
            c_key,
            {
                "platform": c["platform"],
                "contestId": c["contestId"],
                "contestName": c["contestName"],
                "memberIds": set(),
            },
        )
        grp["memberIds"].add(c["memberId"])

    participants = [
        {
            "memberId": m["id"],
            "name": m["name"],
            "branch": m["branch"],
            "academicYear": m["academicYear"],
            "roleLabel": m["roleLabel"],
            "mentorName": mentor_map.get(m.get("mentorId")) if m.get("mentorId") else None,
            "contests": contests_by_member[m["id"]],
        }
        for m in active_members
        if m["id"] in contests_by_member
    ]
    non_participants = [
        {
            "memberId": m["id"],
            "name": m["name"],
            "branch": m["branch"],
            "academicYear": m["academicYear"],
            "roleLabel": m["roleLabel"],
            "mentorName": mentor_map.get(m.get("mentorId")) if m.get("mentorId") else None,
            "platforms": m.get("platforms") or {},
        }
        for m in active_members
        if m["id"] not in contests_by_member
    ]

    date_buckets: Dict[str, Dict[str, set]] = {}
    for c in all_contests:
        if platform and c.get("platform") != platform:
            continue
        bucket = date_buckets.setdefault(
            c["date"], {"members": set(), "contests": set()}
        )
        bucket["members"].add(c["memberId"])
        bucket["contests"].add(f"{c['platform']}: {c['contestName']}")

    recent_contest_dates = [
        {
            "date": d,
            "participantCount": len(info["members"]),
            "contests": sorted(info["contests"]),
        }
        for d, info in sorted(date_buckets.items(), key=lambda kv: kv[0], reverse=True)[
            :12
        ]
    ]

    if format == "csv":
        await state.audit.log(
            _auth.user,
            "analytics.export_contest_attendance",
            "report",
            target_date,
            {"format": "csv"},
        )
        header = [
            "date",
            "memberId",
            "name",
            "branch",
            "mentorName",
            "participated",
            "platform",
            "contestName",
            "rank",
            "ratingAfter",
            "ratingDelta",
            "problemsSolved",
        ]
        p_rows = [
            [
                target_date,
                p["memberId"],
                p["name"],
                p["branch"],
                p["mentorName"] or "",
                "YES",
                c["platform"],
                c["contestName"],
                c.get("rank") if c.get("rank") is not None else "",
                c.get("ratingAfter") if c.get("ratingAfter") is not None else "",
                c.get("ratingDelta") if c.get("ratingDelta") is not None else "",
                c.get("problemsSolved", 0),
            ]
            for p in participants
            for c in p["contests"]
        ]
        np_rows = [
            [
                target_date,
                m["memberId"],
                m["name"],
                m["branch"],
                m["mentorName"] or "",
                "NO",
                "",
                "",
                "",
                "",
                "",
                "",
            ]
            for m in non_participants
        ]
        safe_date = sanitize_filename_part(target_date, "daily")
        return Response(
            content=build_csv(header, p_rows + np_rows),
            media_type="text/csv",
            headers={
                "Content-Disposition": f'attachment; filename="contest-attendance-{safe_date}.csv"'
            },
        )

    pct = (
        round((len(participants) / len(active_members)) * 100)
        if active_members
        else 0
    )
    return {
        "date": target_date,
        "totalActiveMembers": len(active_members),
        "participatedCount": len(participants),
        "absentCount": len(non_participants),
        "participationPercentage": pct,
        "contestsOnDate": [
            {
                "platform": g["platform"],
                "contestId": g["contestId"],
                "contestName": g["contestName"],
                "participantCount": len(g["memberIds"]),
            }
            for g in contest_groups.values()
        ],
        "participants": participants,
        "nonParticipants": non_participants,
        "recentContestDates": recent_contest_dates,
    }


@router.get("/contests/calendar")
async def get_contest_calendar(
    refresh: Optional[str] = Query(None),
    auth: AuthContext = Depends(get_current_auth),
    state: AppState = Depends(get_state),
):
    force_refresh = refresh == "1" and auth.role == "core"
    return await state.contest_calendar.get_calendar_events(force_refresh)
