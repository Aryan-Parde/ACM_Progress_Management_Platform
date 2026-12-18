from __future__ import annotations

import asyncio
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from ..models import DEFAULT_SCORING_WEIGHTS
from ..storage import StorageService


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


class DataRepository:
    def __init__(self, storage: StorageService) -> None:
        self.storage = storage

    async def get_core_users(self) -> List[Dict[str, Any]]:
        res = await self.storage.read_json("users/core.json")
        return res.data if res else []

    async def save_core_users(self, records: List[Dict[str, Any]]) -> None:
        await self.storage.update_json(
            "users/core.json",
            lambda _curr: records,
            "chore(users): update core users",
        )

    async def get_mentors(self) -> List[Dict[str, Any]]:
        res = await self.storage.read_json("users/mentors.json")
        return res.data if res else []

    async def save_mentors(self, records: List[Dict[str, Any]]) -> None:
        await self.storage.update_json(
            "users/mentors.json",
            lambda _curr: records,
            "chore(users): update mentors",
        )

    async def get_members(self) -> List[Dict[str, Any]]:
        items = await self.storage.read_prefix_json("users/members")
        return [
            {
                **data,
                "enrollmentId": data.get("enrollmentId"),
                "year": data.get("year"),
            }
            for _path, data in items
        ]

    async def get_ranked_users(self) -> List[Dict[str, Any]]:
        """Everyone on the leaderboard: all members, plus mentors and Core users
        who have no member record (created directly, not promoted). A promoted
        member keeps their member record, so they are counted once, as a member."""
        members, mentors, cores = await asyncio.gather(
            self.get_members(), self.get_mentors(), self.get_core_users()
        )
        seen_ids = {m["id"] for m in members}
        seen_emails = {
            (m.get("email") or "").strip().lower() for m in members if m.get("email")
        }
        staff: List[Dict[str, Any]] = []
        for role, group in (("mentor", mentors), ("core", cores)):
            for user in group:
                email = (user.get("email") or "").strip().lower()
                if user.get("id") in seen_ids or (email and email in seen_emails):
                    continue
                seen_ids.add(user["id"])
                if email:
                    seen_emails.add(email)
                staff.append(
                    {
                        **user,
                        "role": user.get("role") or role,
                        "status": user.get("status", "active"),
                    }
                )
        return members + staff

    async def get_member_by_id(self, member_id: str) -> Optional[Dict[str, Any]]:
        res = await self.storage.read_json(f"users/members/{member_id}.json")
        if not res or not res.data:
            return None
        return {
            **res.data,
            "enrollmentId": res.data.get("enrollmentId"),
            "year": res.data.get("year"),
        }

    async def save_member(self, member: Dict[str, Any]) -> None:
        await self.storage.update_json(
            f"users/members/{member['id']}.json",
            lambda _curr: member,
            f"feat(users): update member {member['id']}",
        )

    async def remove_invited_user(self, user_id: str) -> Optional[Dict[str, Any]]:
        """Remove an unaccepted invited user record across member, mentor, or core stores."""
        member_path = f"users/members/{user_id}.json"
        existing_member = await self.storage.read_json(member_path)
        if existing_member and existing_member.data:
            await self.storage.delete(
                member_path,
                existing_member.sha,
                f"chore(users): cancel invite for member {user_id}",
            )
            current_assignments = await self.get_current_assignments()
            if any(a.get("memberId") == user_id for a in current_assignments):
                await self.storage.update_json(
                    "assignments/current.json",
                    lambda curr: [a for a in (curr or []) if a.get("memberId") != user_id],
                    f"chore(assignments): remove pending invite assignment for {user_id}",
                )
            return existing_member.data

        mentors = await self.get_mentors()
        target_mentor = next((m for m in mentors if m["id"] == user_id), None)
        if target_mentor:
            await self.save_mentors([m for m in mentors if m["id"] != user_id])
            return target_mentor

        cores = await self.get_core_users()
        target_core = next((c for c in cores if c["id"] == user_id), None)
        if target_core:
            await self.save_core_users([c for c in cores if c["id"] != user_id])
            return target_core

        return None

    @staticmethod
    def _format_role_profile(user: Dict[str, Any], role: str) -> Dict[str, Any]:
        return {
            **user,
            "role": role,
            "enrollmentId": user.get("enrollmentId"),
            "year": user.get("year"),
            "platforms": user.get("platforms", {}),
            "emailVerified": user.get("emailVerified", True),
        }

    async def get_all_users(self) -> List[Dict[str, Any]]:
        cores, mentors, members = await asyncio.gather(
            self.get_core_users(),
            self.get_mentors(),
            self.get_members(),
        )

        core_profiles = [self._format_role_profile(c, "core") for c in cores]
        mentor_profiles = [self._format_role_profile(m, "mentor") for m in mentors]

        by_id: Dict[str, Dict[str, Any]] = {}
        for u in core_profiles + mentor_profiles + members:
            by_id[u["id"]] = u
        return list(by_id.values())

    async def get_user_by_id(self, user_id: str) -> Optional[Dict[str, Any]]:
        member_files = await self.storage.list("users/members")
        if f"users/members/{user_id}.json" in member_files:
            member = await self.get_member_by_id(user_id)
            if member is not None:
                return member

        cores, mentors = await asyncio.gather(
            self.get_core_users(),
            self.get_mentors(),
        )
        for m in mentors:
            if m.get("id") == user_id:
                return self._format_role_profile(m, "mentor")
        for c in cores:
            if c.get("id") == user_id:
                return self._format_role_profile(c, "core")
        return None

    async def get_user_by_email(self, email: str) -> Optional[Dict[str, Any]]:
        target = (email or "").strip().lower()
        if not target:
            return None
        for u in await self.get_all_users():
            existing = (u.get("email") or "").strip().lower()
            if existing and existing == target:
                return u
        return None

    async def is_enrollment_id_taken(
        self, enrollment_id: str, exclude_user_id: Optional[str] = None
    ) -> bool:
        target = enrollment_id.strip().upper()
        for u in await self.get_all_users():
            if exclude_user_id and u["id"] == exclude_user_id:
                continue
            existing = (u.get("enrollmentId") or "").strip().upper()
            if existing and existing == target:
                return True
        return False

    async def get_current_assignments(self) -> List[Dict[str, Any]]:
        res = await self.storage.read_json("assignments/current.json")
        return res.data if res else []

    async def get_assignment_history(self) -> List[Dict[str, Any]]:
        res = await self.storage.read_json("assignments/history.json")
        return res.data if res else []

    async def assign_member_to_mentor(
        self,
        member_id: str,
        new_mentor_id: str,
        assigned_by: str,
        semester: str,
        academic_year: str,
        reason: str,
    ) -> Dict[str, Any]:
        previous_mentor_id: Optional[str] = None
        now = _utc_now_iso()
        new_assignment = {
            "memberId": member_id,
            "mentorId": new_mentor_id,
            "assignedAt": now,
            "assignedBy": assigned_by,
            "semester": semester,
            "academicYear": academic_year,
            "reason": reason,
            "active": True,
        }

        def _update_current(curr: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
            nonlocal previous_mentor_id
            previous_mentor_id = None
            items = curr or []
            existing = next((a for a in items if a["memberId"] == member_id), None)
            if existing:
                previous_mentor_id = existing.get("mentorId")
                return [
                    new_assignment if a["memberId"] == member_id else a for a in items
                ]
            return items + [new_assignment]

        await self.storage.update_json(
            "assignments/current.json",
            _update_current,
            f"feat(assignments): assign {member_id} to {new_mentor_id}",
        )

        member = await self.get_member_by_id(member_id)
        if previous_mentor_id is None and member:
            previous_mentor_id = member.get("mentorId")

        history_entry = {
            "id": f"assign-{uuid.uuid4().hex[:8]}",
            "memberId": member_id,
            "previousMentorId": previous_mentor_id,
            "newMentorId": new_mentor_id,
            "changedAt": now,
            "changedBy": assigned_by,
            "semester": semester,
            "academicYear": academic_year,
            "reason": reason,
        }
        await self.storage.update_json(
            "assignments/history.json",
            lambda curr: (curr or []) + [history_entry],
            f"chore(assignments): log assignment history for {member_id}",
        )

        if member:
            await self.save_member({**member, "mentorId": new_mentor_id})

        return new_assignment

    async def get_potd_rotation(self) -> Dict[str, Any]:
        res = await self.storage.read_json("potds/rotation.json")
        if res and res.data and len(res.data.get("mentorOrder") or []) > 0:
            return res.data
        mentors = await self.get_mentors()
        return {
            "anchorDate": "2026-12-01",
            "mentorOrder": [m["id"] for m in mentors if m.get("status") == "active"],
            "overrides": {},
        }

    async def save_potd_rotation(self, config: Dict[str, Any]) -> None:
        await self.storage.update_json(
            "potds/rotation.json",
            lambda _curr: config,
            "chore(potd): update mentor POTD rotation schedule",
        )

    async def get_potd_by_date(self, date_str: str) -> Optional[Dict[str, Any]]:
        parts = date_str.split("-")
        if len(parts) != 3 or not all(parts):
            return None
        year, month, day = parts
        res = await self.storage.read_json(f"potds/{year}/{month}-{day}.json")
        return res.data if res else None

    async def save_potd(self, potd: Dict[str, Any]) -> None:
        year, month, day = potd["date"].split("-")
        file_path = f"potds/{year}/{month}-{day}.json"
        await self.storage.update_json(
            file_path,
            lambda _curr: potd,
            f"feat(potd): save POTD {potd['id']} for {potd['date']}",
        )

        def _update_history(curr: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
            items = list(curr or [])
            idx = next(
                (
                    i
                    for i, p in enumerate(items)
                    if p.get("id") == potd["id"] or p.get("date") == potd["date"]
                ),
                -1,
            )
            if idx >= 0:
                items[idx] = potd
                return items
            return sorted(
                [potd] + items, key=lambda p: str(p.get("date", "")), reverse=True
            )

        await self.storage.update_json(
            "potds/history.json",
            _update_history,
            f"chore(potd): update POTD history for {potd['date']}",
        )

    async def get_potd_history(self) -> List[Dict[str, Any]]:
        res = await self.storage.read_json("potds/history.json")
        return res.data if res else []

    async def get_member_submissions(self, member_id: str) -> List[Dict[str, Any]]:
        res = await self.storage.read_json(f"submissions/{member_id}/potd-submissions.json")
        return res.data if res else []

    async def save_member_submissions(
        self, member_id: str, submissions: List[Dict[str, Any]]
    ) -> None:
        await self.storage.update_json(
            f"submissions/{member_id}/potd-submissions.json",
            lambda _curr: submissions,
            f"feat(submissions): update POTD submissions for {member_id}",
        )

    async def get_all_submissions_by_member(self) -> Dict[str, List[Dict[str, Any]]]:
        items = await self.storage.read_prefix_json("submissions")
        by_member: Dict[str, List[Dict[str, Any]]] = {}
        for path, rows in items:
            if not isinstance(rows, list):
                continue
            parts = path.split("/")
            member_id = parts[1] if len(parts) >= 3 else ""
            if member_id:
                by_member.setdefault(member_id, []).extend(rows)
        return by_member

    async def get_all_submissions(self) -> List[Dict[str, Any]]:
        items = await self.storage.read_prefix_json("submissions")
        out: List[Dict[str, Any]] = []
        for _path, rows in items:
            if isinstance(rows, list):
                out.extend(rows)
        return out

    async def get_cp_profile(self, member_id: str) -> Optional[Dict[str, Any]]:
        res = await self.storage.read_json(f"profiles/{member_id}.json")
        return res.data if res else None

    async def get_all_cp_profiles_map(self) -> Dict[str, Dict[str, Any]]:
        items = await self.storage.read_prefix_json("profiles")
        out: Dict[str, Dict[str, Any]] = {}
        for path, profile in items:
            if not isinstance(profile, dict):
                continue
            member_id = profile.get("memberId")
            if not member_id:
                filename = path.rsplit("/", 1)[-1]
                member_id = filename[:-5] if filename.endswith(".json") else filename
            if member_id:
                out[member_id] = profile
        return out

    async def save_cp_profile(self, profile: Dict[str, Any]) -> None:
        await self.storage.update_json(
            f"profiles/{profile['memberId']}.json",
            lambda _curr: profile,
            f"chore(profiles): update CP profile for {profile['memberId']}",
        )

    async def get_all_snapshots_by_member(self) -> Dict[str, List[Dict[str, Any]]]:
        items = await self.storage.read_prefix_json("statistics/snapshots")
        by_member: Dict[str, List[Dict[str, Any]]] = {}
        for _path, rows in items:
            for snap in rows or []:
                mid = snap.get("memberId")
                if mid:
                    by_member.setdefault(mid, []).append(snap)
        for snaps in by_member.values():
            snaps.sort(key=lambda s: str(s.get("date", "")))
        return by_member

    async def get_member_snapshots(self, member_id: str) -> List[Dict[str, Any]]:
        items = await self.storage.read_prefix_json("statistics/snapshots")
        out: List[Dict[str, Any]] = []
        for _path, rows in items:
            for snap in rows or []:
                if snap.get("memberId") == member_id:
                    out.append(snap)
        return sorted(out, key=lambda s: str(s.get("date", "")))

    async def append_daily_snapshots(
        self,
        date_str: str,
        snapshots: List[Dict[str, Any]],
        overwrite_existing: bool = False,
    ) -> None:
        file_path = f"statistics/snapshots/{date_str}.json"
        incoming_by_id = {s["memberId"]: s for s in snapshots}

        def _updater(curr: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
            existing = curr or []
            base = (
                [incoming_by_id.get(s["memberId"], s) for s in existing]
                if overwrite_existing
                else existing
            )
            base_ids = {s["memberId"] for s in base}
            additions = [s for s in snapshots if s["memberId"] not in base_ids]
            return base + additions

        action = "upsert" if overwrite_existing else "append"
        await self.storage.update_json(
            file_path, _updater, f"chore(stats): {action} snapshots for {date_str}"
        )

    async def clear_member_snapshot_ratings(
        self, member_id: str, platforms: List[str]
    ) -> None:
        if not platforms:
            return
        files = sorted(
            f for f in await self.storage.list("statistics/snapshots") if f.endswith(".json")
        )
        clear_lc = "LeetCode" in platforms
        clear_cf = "Codeforces" in platforms
        clear_cc = "CodeChef" in platforms

        for file_path in files:
            current = await self.storage.read_json(file_path)
            if not current:
                continue
            needs_update = any(
                s.get("memberId") == member_id
                and (
                    (clear_lc and s.get("leetcodeRating") is not None)
                    or (clear_cf and s.get("codeforcesRating") is not None)
                    or (clear_cc and s.get("codechefRating") is not None)
                )
                for s in current.data
            )
            if not needs_update:
                continue

            def _clear(curr: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
                out = []
                for s in curr or []:
                    if s.get("memberId") == member_id:
                        out.append(
                            {
                                **s,
                                "leetcodeRating": (
                                    None if clear_lc else s.get("leetcodeRating")
                                ),
                                "codeforcesRating": (
                                    None if clear_cf else s.get("codeforcesRating")
                                ),
                                "codechefRating": (
                                    None if clear_cc else s.get("codechefRating")
                                ),
                            }
                        )
                    else:
                        out.append(s)
                return out

            await self.storage.update_json(
                file_path, _clear, f"chore(stats): clear stale ratings for {member_id}"
            )

    async def get_contests(self, member_id: Optional[str] = None) -> List[Dict[str, Any]]:
        res = await self.storage.read_json("contests/contest-history.json")
        items = res.data if res else []
        if member_id:
            return [c for c in items if c.get("memberId") == member_id]
        return items

    async def remove_contests_for_member_platforms(
        self, member_id: str, platforms: List[str]
    ) -> None:
        if not platforms:
            return
        target_platforms = set(platforms)
        await self.storage.update_json(
            "contests/contest-history.json",
            lambda curr: [
                c
                for c in (curr or [])
                if not (
                    c.get("memberId") == member_id
                    and c.get("platform") in target_platforms
                )
            ],
            f"chore(contests): clear stale contest records for {member_id}",
        )

    async def append_contests(
        self, records: List[Dict[str, Any]], replace_existing: bool = False
    ) -> None:
        def _updater(curr: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
            items = curr or []
            if replace_existing:
                incoming_by_key: Dict[str, Dict[str, Any]] = {
                    f"{r['memberId']}:{r['platform']}:{r['contestId']}": r
                    for r in records
                }
                merged = [
                    incoming_by_key.pop(
                        f"{c['memberId']}:{c['platform']}:{c['contestId']}", c
                    )
                    for c in items
                ]
                return sorted(
                    merged + list(incoming_by_key.values()),
                    key=lambda c: str(c.get("date", "")),
                    reverse=True,
                )

            existing_keys = {
                f"{c['memberId']}:{c['platform']}:{c['contestId']}" for c in items
            }
            deduped = [
                r
                for r in records
                if f"{r['memberId']}:{r['platform']}:{r['contestId']}"
                not in existing_keys
            ]
            return sorted(
                items + deduped, key=lambda c: str(c.get("date", "")), reverse=True
            )

        await self.storage.update_json(
            "contests/contest-history.json",
            _updater,
            "chore(contests): append deduplicated contest records",
        )

    async def get_achievement_definitions(self) -> List[Dict[str, Any]]:
        res = await self.storage.read_json("achievements/definitions.json")
        return res.data if res else []

    async def get_user_achievements(self, member_id: str) -> List[Dict[str, Any]]:
        res = await self.storage.read_json("achievements/user-achievements.json")
        items = res.data if res else []
        return [u for u in items if u.get("memberId") == member_id]

    async def unlock_achievement(
        self, member_id: str, achievement_id: str
    ) -> Optional[Dict[str, Any]]:
        created: Optional[Dict[str, Any]] = None

        def _updater(curr: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
            nonlocal created
            created = None
            items = curr or []
            if any(
                a.get("memberId") == member_id
                and a.get("achievementId") == achievement_id
                for a in items
            ):
                return items
            created = {
                "id": f"ua-{uuid.uuid4().hex[:8]}",
                "memberId": member_id,
                "achievementId": achievement_id,
                "unlockedAt": _utc_now_iso(),
            }
            return items + [created]

        await self.storage.update_json(
            "achievements/user-achievements.json",
            _updater,
            f"feat(achievements): unlock {achievement_id} for {member_id}",
        )
        return created

    async def get_notifications(self, user_id: str) -> List[Dict[str, Any]]:
        res = await self.storage.read_json("notifications/notifications.json")
        items = res.data if res else []
        visible = [
            n
            for n in items
            if n.get("recipientId") == user_id or n.get("recipientId") == "all"
        ]
        return sorted(visible, key=lambda n: str(n.get("createdAt", "")), reverse=True)

    async def get_club_notices(self, limit: int = 20) -> List[Dict[str, Any]]:
        res = await self.storage.read_json("notifications/notifications.json")
        items = res.data if res else []
        notices = [
            n
            for n in items
            if n.get("recipientId") == "all" and n.get("type") == "announcement"
        ]
        ordered = sorted(
            notices, key=lambda n: str(n.get("createdAt", "")), reverse=True
        )
        return ordered[:limit]

    async def create_notification(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        item = {
            **payload,
            "id": f"notif-{uuid.uuid4().hex[:8]}",
            "readBy": [],
            "createdAt": _utc_now_iso(),
        }

        def _append_preserving_club_notices(
            curr: Optional[List[Dict[str, Any]]]
        ) -> List[Dict[str, Any]]:
            merged = [item] + list(curr or [])
            club_notices = [
                n
                for n in merged
                if n.get("recipientId") == "all" and n.get("type") == "announcement"
            ][:100]
            other = [
                n
                for n in merged
                if not (n.get("recipientId") == "all" and n.get("type") == "announcement")
            ][:300]
            return sorted(
                club_notices + other,
                key=lambda n: str(n.get("createdAt", "")),
                reverse=True,
            )

        await self.storage.update_json(
            "notifications/notifications.json",
            _append_preserving_club_notices,
            f"chore(notifications): {item['type']}",
        )
        return item

    async def mark_notification_read(self, notif_id: str, user_id: str) -> bool:
        found = False

        def _updater(curr: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
            nonlocal found
            found = False
            out: List[Dict[str, Any]] = []
            for n in curr or []:
                is_owner = (
                    n.get("recipientId") == user_id or n.get("recipientId") == "all"
                )
                if n.get("id") == notif_id and is_owner:
                    found = True
                    readers = list(n.get("readBy") or [])
                    if user_id not in readers:
                        readers.append(user_id)
                    out.append({**n, "readBy": readers})
                else:
                    out.append(n)
            return out

        await self.storage.update_json(
            "notifications/notifications.json",
            _updater,
            "chore(notifications): mark notification read",
        )
        return found

    async def mark_all_notifications_read(self, user_id: str) -> None:
        def _updater(curr: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
            return [
                {**n, "readBy": list(n.get("readBy") or []) + [user_id]}
                if (
                    n.get("recipientId") == user_id
                    or n.get("recipientId") == "all"
                )
                and user_id not in (n.get("readBy") or [])
                else n
                for n in (curr or [])
            ]

        await self.storage.update_json(
            "notifications/notifications.json",
            _updater,
            "chore(notifications): mark all read",
        )

    async def get_member_feedback(self, member_id: str) -> List[Dict[str, Any]]:
        res = await self.storage.read_json(f"feedback/{member_id}.json")
        return sorted(
            res.data if res else [],
            key=lambda f: str(f.get("createdAt", "")),
            reverse=True,
        )

    async def add_mentor_feedback(self, feedback: Dict[str, Any]) -> None:
        await self.storage.update_json(
            f"feedback/{feedback['memberId']}.json",
            lambda curr: [feedback] + (curr or []),
            f"feat(feedback): mentor feedback for {feedback['memberId']}",
        )

    async def append_audit_log(self, entry: Dict[str, Any]) -> None:
        date_key = str(entry["timestamp"])[:10]
        await self.storage.update_json(
            f"audit-logs/{date_key}.json",
            lambda curr: [entry] + (curr or []),
            f"chore(audit): {entry['action']}",
        )

    async def get_audit_logs(self, limit: int = 100) -> List[Dict[str, Any]]:
        files = sorted(
            (f for f in await self.storage.list("audit-logs") if f.endswith(".json")),
            reverse=True,
        )
        results: List[Dict[str, Any]] = []
        for file_path in files:
            res = await self.storage.read_json(file_path)
            if res:
                results.extend(res.data)
            if len(results) >= limit:
                break
        return sorted(
            results, key=lambda l: str(l.get("timestamp", "")), reverse=True
        )[:limit]

    async def get_platform_settings(self) -> Dict[str, Any]:
        res = await self.storage.read_json("config/platform-settings.json")
        if res and res.data:
            return res.data
        return {
            "clubName": "ACM Student Chapter",
            "chapterName": "ACM Ascent",
            "scoringWeights": dict(DEFAULT_SCORING_WEIGHTS),
            "mentorPermissions": {"canPublishPotdOnTurn": True},
            "syncScheduleCron": "0 0 * * *",
            "syncTimezone": "Asia/Kolkata",
            "integrationsEnabled": {
                "leetcode": True,
                "codeforces": True,
                "codechef": True,
            },
            "activeBatchId": "batch-2026-fall",
            "batches": [],
        }

    async def save_platform_settings(self, settings: Dict[str, Any]) -> None:
        await self.storage.update_json(
            "config/platform-settings.json",
            lambda _curr: settings,
            "chore(config): update platform settings",
        )

    async def save_leaderboards_snapshot(self, payload: Any) -> None:
        await self.storage.update_json(
            "statistics/leaderboards.json",
            lambda _curr: payload,
            "chore(stats): update computed leaderboards",
        )

    async def get_profile_change_requests(self) -> List[Dict[str, Any]]:
        res = await self.storage.read_json("profiles/change-requests.json")
        return sorted(
            res.data if res else [],
            key=lambda r: str(r.get("requestedAt", "")),
            reverse=True,
        )

    async def save_profile_change_request(self, req: Dict[str, Any]) -> None:
        def _updater(curr: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
            items = [
                item
                for item in (curr or [])
                if not (
                    item.get("userId") == req["userId"]
                    and item.get("status") == "pending"
                )
            ]
            return [req] + items

        await self.storage.update_json(
            "profiles/change-requests.json",
            _updater,
            f"feat(profiles): request handle change for {req['userId']}",
        )

    async def update_profile_change_request(
        self,
        req_id: str,
        patch: Dict[str, Any],
        expected_status: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        updated: Optional[Dict[str, Any]] = None

        def _updater(curr: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
            nonlocal updated
            updated = None
            out = []
            for item in curr or []:
                if item.get("id") == req_id and (
                    expected_status is None or item.get("status") == expected_status
                ):
                    updated = {**item, **{k: v for k, v in patch.items() if v is not None}}
                    out.append(updated)
                else:
                    out.append(item)
            return out

        await self.storage.update_json(
            "profiles/change-requests.json",
            _updater,
            f"feat(profiles): update change request {req_id}",
        )
        return updated

    async def delete_pending_profile_change_request(
        self, req_id: str, user_id: str
    ) -> bool:
        deleted = False

        def _updater(curr: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
            nonlocal deleted
            deleted = False
            out = []
            for item in curr or []:
                if (
                    item.get("id") == req_id
                    and item.get("userId") == user_id
                    and item.get("status") == "pending"
                ):
                    deleted = True
                else:
                    out.append(item)
            return out

        await self.storage.update_json(
            "profiles/change-requests.json",
            _updater,
            f"chore(profiles): cancel change request {req_id}",
        )
        return deleted
