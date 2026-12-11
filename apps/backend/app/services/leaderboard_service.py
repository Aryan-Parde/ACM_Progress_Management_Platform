from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from ..scoring import compute_club_scores
from .data_repository import DataRepository


class LeaderboardService:
    def __init__(self, repo: DataRepository) -> None:
        self.repo = repo

    async def get_leaderboard(
        self,
        lb_type: str = "acm-overall",
        mentor_id_filter: Optional[str] = None,
    ) -> Dict[str, Any]:
        members, mentors, potd_history, settings = await asyncio.gather(
            self.repo.get_members(),
            self.repo.get_mentors(),
            self.repo.get_potd_history(),
            self.repo.get_platform_settings(),
        )

        active_members = [m for m in members if m.get("status") == "active"]
        mentor_map = {m["id"]: m["name"] for m in mentors}
        published_count = sum(1 for p in potd_history if p.get("status") == "published")

        async def load_input(user: Dict[str, Any]) -> Dict[str, Any]:
            profile, submissions, snapshots = await asyncio.gather(
                self.repo.get_cp_profile(user["id"]),
                self.repo.get_member_submissions(user["id"]),
                self.repo.get_member_snapshots(user["id"]),
            )
            return {
                "user": user,
                "profile": profile,
                "submissions": submissions,
                "snapshots": snapshots,
                "totalPublishedPotds": published_count,
            }

        score_inputs = await asyncio.gather(*(load_input(u) for u in active_members))
        computed = compute_club_scores(score_inputs, settings.get("scoringWeights"))

        entries: List[Dict[str, Any]] = []
        for item in score_inputs:
            user = item["user"]
            s = computed[user["id"]]
            prof = item["profile"] or {}
            lc = prof.get("leetcode") or {}
            cf = prof.get("codeforces") or {}
            cc = prof.get("codechef") or {}
            mentor_id = user.get("mentorId")
            entries.append(
                {
                    "rank": 0,
                    "memberId": user["id"],
                    "name": user["name"],
                    "branch": user["branch"],
                    "academicYear": user["academicYear"],
                    "mentorId": mentor_id,
                    "mentorName": mentor_map.get(mentor_id) if mentor_id else None,
                    "acmScore": s["acmScore"],
                    "components": {"P": s["P"], "C": s["C"], "D": s["D"], "A": s["A"]},
                    "leetcodeRating": lc.get("contestRating"),
                    "leetcodeSolved": lc.get("totalSolved") or 0,
                    "leetcodeHandle": lc.get("username"),
                    "leetcodeEasy": lc.get("easySolved") or 0,
                    "leetcodeMedium": lc.get("mediumSolved") or 0,
                    "leetcodeHard": lc.get("hardSolved") or 0,
                    "leetcodeContests": lc.get("contestsAttended") or 0,
                    "codeforcesRating": cf.get("rating"),
                    "codeforcesSolved": cf.get("solvedCount") or 0,
                    "codeforcesHandle": cf.get("handle"),
                    "codeforcesMaxRating": cf.get("maxRating"),
                    "codeforcesRank": cf.get("rank"),
                    "codechefRating": cc.get("rating"),
                    "codechefSolved": cc.get("solvedCount") or 0,
                    "codechefHandle": cc.get("username"),
                    "codechefHighestRating": cc.get("highestRating"),
                    "codechefStars": cc.get("stars"),
                    "potdsVerified": s["potdsVerified"],
                    "currentStreak": s["currentStreak"],
                    "improvementDelta": s["improvementDelta"],
                }
            )

        if mentor_id_filter:
            entries = [e for e in entries if e.get("mentorId") == mentor_id_filter]

        def sort_key(e: Dict[str, Any]) -> Any:
            if lb_type == "leetcode":
                return (e.get("leetcodeRating") or 0, e.get("leetcodeSolved") or 0)
            if lb_type == "codeforces":
                return (e.get("codeforcesRating") or 0, e.get("codeforcesSolved") or 0)
            if lb_type == "codechef":
                return (e.get("codechefRating") or 0, e.get("codechefSolved") or 0)
            if lb_type == "acm-potd":
                return (e.get("potdsVerified") or 0, e.get("acmScore") or 0)
            if lb_type == "most-improved":
                return (e.get("improvementDelta") or 0, e.get("acmScore") or 0)
            if lb_type == "most-consistent":
                return (e.get("currentStreak") or 0, e["components"]["D"])
            return e.get("acmScore") or 0

        entries.sort(key=sort_key, reverse=True)
        for idx, entry in enumerate(entries):
            entry["rank"] = idx + 1

        return {
            "type": lb_type,
            "generatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "entries": entries,
        }
