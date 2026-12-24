from __future__ import annotations

import asyncio
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import httpx

from ..integrations import CodeChefClient, CodeforcesClient, GitHubClient, LeetCodeClient
from ..scoring import compute_club_scores, is_submission_verified
from ..streaks import current_streak
from .audit_service import AuditService
from .data_repository import DataRepository
from .leaderboard_service import LeaderboardService, resolve_leaderboard_year
from .potd_auto_detect import PotdAutoDetectService


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _is_transient(err: Exception) -> bool:
    """Network hiccups, timeouts, rate limits and 5xx are worth one retry."""
    if isinstance(err, (httpx.TimeoutException, httpx.TransportError)):
        return True
    msg = str(err)
    return any(code in msg for code in ("HTTP 429", "HTTP 500", "HTTP 502", "HTTP 503", "HTTP 504"))


async def _fetch_with_retry(call: Any, retries: int = 1, delay_s: float = 1.5) -> Any:
    for attempt in range(retries + 1):
        try:
            return await call()
        except Exception as err:
            if attempt >= retries or not _is_transient(err):
                raise
            await asyncio.sleep(delay_s)


def parse_contest_identifier(
    raw: Optional[str],
) -> Tuple[Optional[str], Optional[str], Optional[str]]:
    """Extract (inferred_platform, contest_id, contest_slug) from a raw ID, slug, or URL."""
    text = (raw or "").strip()
    if not text:
        return None, None, None

    cf_match = re.search(
        r"codeforces\.com/(?:contest|contests|gym)/(\d+)", text, re.I
    )
    if cf_match:
        return "Codeforces", cf_match.group(1), None

    lc_match = re.search(r"leetcode\.com/contest/([A-Za-z0-9-]+)", text, re.I)
    if lc_match:
        return "LeetCode", None, lc_match.group(1).lower()

    cc_match = re.search(
        r"codechef\.com/(?:contests?/)?(?!problems/|users/)([A-Za-z0-9_-]+)", text, re.I
    )
    if cc_match:
        return "CodeChef", cc_match.group(1), None

    if re.match(r"^(?:bi)?weekly[-\s]+contest[-\s]+\d+$", text, re.I):
        return "LeetCode", None, text.lower()

    return None, text, None


def _normalize_contest_text(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", value.lower()).strip()


class SyncService:
    def __init__(
        self,
        repo: DataRepository,
        leaderboard_service: LeaderboardService,
        allow_live_cp_fetch: bool,
        audit: Optional[AuditService] = None,
    ) -> None:
        self.repo = repo
        self.leaderboard_service = leaderboard_service
        self.allow_live_cp_fetch = allow_live_cp_fetch
        self.leetcode = LeetCodeClient()
        self.codeforces = CodeforcesClient()
        self.codechef = CodeChefClient()
        self.github = GitHubClient()
        self.auto_detect = PotdAutoDetectService(repo, audit)

    async def sync_member(self, member_id: str) -> Dict[str, Any]:
        result = await self._sync_member_internal(member_id)
        await self._refresh_snapshots_for_today(member_id)
        return result

    async def _sync_member_internal(self, member_id: str) -> Dict[str, Any]:
        user = await self.repo.get_member_by_id(member_id) or await self.repo.get_user_by_id(
            member_id
        )
        if not user:
            raise ValueError(f"Member {member_id} not found")

        settings, existing_profile = await asyncio.gather(
            self.repo.get_platform_settings(),
            self.repo.get_cp_profile(member_id),
        )
        existing = existing_profile or {
            "memberId": member_id,
            "handles": dict(user.get("platforms") or {}),
            "leetcode": None,
            "codeforces": None,
            "codechef": None,
            "updatedAt": _utc_now_iso(),
        }

        handles = dict(user.get("platforms") or {})
        ex_handles = existing.get("handles") or {}

        lc_prev = ex_handles.get("leetcode") or (existing.get("leetcode") or {}).get("username") or ""
        cf_prev = ex_handles.get("codeforces") or (existing.get("codeforces") or {}).get("handle") or ""
        cc_prev = ex_handles.get("codechef") or (existing.get("codechef") or {}).get("username") or ""

        lc_changed = lc_prev.strip().lower() != (handles.get("leetcode") or "").strip().lower()
        cf_changed = cf_prev.strip().lower() != (handles.get("codeforces") or "").strip().lower()
        cc_changed = cc_prev.strip().lower() != (handles.get("codechef") or "").strip().lower()

        changed_platforms: List[str] = []
        if lc_changed:
            changed_platforms.append("LeetCode")
        if cf_changed:
            changed_platforms.append("Codeforces")
        if cc_changed:
            changed_platforms.append("CodeChef")

        errors: List[str] = []
        contests_to_append: List[Dict[str, Any]] = []
        integrations = settings.get("integrationsEnabled") or {}

        async def sync_platform(
            label: str,
            handle: Optional[str],
            enabled: bool,
            changed: bool,
            prev_stats: Optional[Dict[str, Any]],
            fetcher: Any,
            default_err: str,
        ) -> Optional[Dict[str, Any]]:
            next_stats = (None if changed else prev_stats) if handle else None
            if handle and enabled:
                try:
                    res = await _fetch_with_retry(
                        lambda: fetcher.fetch_profile(
                            handle, member_id, None if changed else prev_stats, self.allow_live_cp_fetch
                        )
                    )
                    contests_to_append.extend(res["contests"])
                    return res["stats"]
                except Exception as err:
                    msg = str(err) or default_err
                    errors.append(f"{label}: {msg}")
                    if next_stats:
                        return {**next_stats, "syncStatus": "error", "lastError": msg}
            return next_stats

        # Fetch all platforms at the same time instead of one after another.
        next_lc, next_cf, next_cc, next_gh = await asyncio.gather(
            sync_platform(
                "LeetCode",
                handles.get("leetcode"),
                bool(integrations.get("leetcode", True)),
                lc_changed,
                existing.get("leetcode"),
                self.leetcode,
                "LeetCode sync failed",
            ),
            sync_platform(
                "Codeforces",
                handles.get("codeforces"),
                bool(integrations.get("codeforces", True)),
                cf_changed,
                existing.get("codeforces"),
                self.codeforces,
                "Codeforces sync failed",
            ),
            sync_platform(
                "CodeChef",
                handles.get("codechef"),
                bool(integrations.get("codechef", True)),
                cc_changed,
                existing.get("codechef"),
                self.codechef,
                "CodeChef sync failed",
            ),
            # GitHub feeds the Development view only: no contests or scoring.
            sync_platform(
                "GitHub",
                handles.get("github"),
                bool(integrations.get("github", True)),
                (ex_handles.get("github") or "").strip().lower()
                != (handles.get("github") or "").strip().lower(),
                existing.get("github"),
                self.github,
                "GitHub sync failed",
            ),
        )

        updated_profile = {
            "memberId": member_id,
            "handles": handles,
            "leetcode": next_lc,
            "codeforces": next_cf,
            "codechef": next_cc,
            "github": next_gh,
            "updatedAt": _utc_now_iso(),
        }

        await self.repo.save_cp_profile(updated_profile)
        if changed_platforms:
            await asyncio.gather(
                self.repo.remove_contests_for_member_platforms(member_id, changed_platforms),
                self.repo.clear_member_snapshot_ratings(member_id, changed_platforms),
            )
        if contests_to_append:
            await self.repo.append_contests(contests_to_append)

        if errors:
            await self.repo.create_notification(
                {
                    "recipientId": member_id,
                    "type": "sync_failed",
                    "title": "Profile Sync Warning",
                    "message": (
                        f"Some platforms failed to refresh: {'; '.join(errors)}. "
                        "Previous valid stats were preserved."
                    ),
                    "link": "/profiles",
                }
            )

        detection = await self.auto_detect.detect_for_member(member_id, updated_profile)
        await self.evaluate_achievements_for_member(member_id, updated_profile)

        return {
            "memberId": member_id,
            "success": len(errors) == 0,
            "errors": errors,
            "profile": updated_profile,
            "autoDetectedPotds": [d["potdId"] for d in detection["detected"]],
        }

    async def sync_all_members(self) -> Dict[str, Any]:
        # Mentors and Core users are ranked too, so their stats are synced daily.
        members = [
            m for m in await self.repo.get_ranked_users() if m.get("status") == "active"
        ]
        results = []
        for i, m in enumerate(members):
            # Space members out so CodeChef/LeetCode don't rate-limit the server.
            if i and self.allow_live_cp_fetch:
                await asyncio.sleep(1.5)
            try:
                results.append(await self._sync_member_internal(m["id"]))
            except Exception as err:
                results.append({"memberId": m["id"], "success": False, "errors": [str(err)]})

        await self._refresh_snapshots_for_today()
        return {
            "syncedCount": sum(1 for r in results if r["success"]),
            "failedCount": sum(1 for r in results if not r["success"]),
            "results": results,
        }

    async def _refresh_snapshots_for_today(
        self, only_member_id: Optional[str] = None
    ) -> None:
        today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        (
            members_all,
            potd_history,
            settings,
            profiles_map,
            subs_map,
            snaps_map,
        ) = await asyncio.gather(
            self.repo.get_ranked_users(),
            self.repo.get_potd_history(),
            self.repo.get_platform_settings(),
            self.repo.get_all_cp_profiles_map(),
            self.repo.get_all_submissions_by_member(),
            self.repo.get_all_snapshots_by_member(),
        )
        members = [m for m in members_all if m.get("status") == "active"]
        published_count = sum(1 for p in potd_history if p.get("status") == "published")

        member_data = [
            {
                "user": user,
                # Same year rule as the leaderboard so snapshot ACM scores and
                # the live board agree on who carries the POTD component.
                "yearOfStudy": resolve_leaderboard_year(user),
                "profile": profiles_map.get(user["id"]),
                "submissions": subs_map.get(user["id"], []),
                "snapshots": snaps_map.get(user["id"], []),
                "totalPublishedPotds": published_count,
            }
            for user in members
        ]
        scores = compute_club_scores(member_data, settings.get("scoringWeights"))

        targets = (
            [d for d in member_data if d["user"]["id"] == only_member_id]
            if only_member_id
            else member_data
        )
        if only_member_id and not targets:
            extra_user = await self.repo.get_user_by_id(only_member_id)
            if extra_user:
                extra_entry = {
                    "user": extra_user,
                    "yearOfStudy": resolve_leaderboard_year(extra_user),
                    "profile": profiles_map.get(only_member_id),
                    "submissions": subs_map.get(only_member_id, []),
                    "snapshots": snaps_map.get(only_member_id, []),
                    "totalPublishedPotds": published_count,
                }
                extra_scores = compute_club_scores(
                    member_data + [extra_entry], settings.get("scoringWeights")
                )
                scores[only_member_id] = extra_scores.get(only_member_id) or {}
                targets = [extra_entry]

        snapshots = []
        for entry in targets:
            uid = entry["user"]["id"]
            profile = entry["profile"] or {}
            subs = entry["submissions"]
            s = scores.get(uid) or {}
            snapshots.append(
                {
                    "date": today,
                    "memberId": uid,
                    "totalSolvedAllPlatforms": s.get("totalSolved", 0),
                    "leetcodeRating": (profile.get("leetcode") or {}).get("contestRating"),
                    "codeforcesRating": (profile.get("codeforces") or {}).get("rating"),
                    "codechefRating": (profile.get("codechef") or {}).get("rating"),
                    "acmPotdsVerified": sum(
                        1 for sub in subs if is_submission_verified(sub)
                    ),
                    "acmScore": s.get("acmScore", 0),
                }
            )

        if snapshots:
            await self.repo.append_daily_snapshots(today, snapshots, True)

        await self.leaderboard_service.invalidate()
        overall = await self.leaderboard_service.get_leaderboard("acm-overall")
        await self.repo.save_leaderboards_snapshot(overall)

    async def evaluate_achievements_for_member(
        self, member_id: str, profile: Optional[Dict[str, Any]]
    ) -> None:
        defs, subs = await asyncio.gather(
            self.repo.get_achievement_definitions(),
            self.repo.get_member_submissions(member_id),
        )
        verified_potds = sum(1 for s in subs if is_submission_verified(s))
        lc = (profile or {}).get("leetcode") or {}
        cf = (profile or {}).get("codeforces") or {}
        cc = (profile or {}).get("codechef") or {}
        total_solved = (
            int(lc.get("totalSolved") or 0)
            + int(cf.get("solvedCount") or 0)
            + int(cc.get("solvedCount") or 0)
        )
        streak = current_streak(profile)
        best_rating = max(
            float(lc.get("contestRating") or 0),
            float(cf.get("rating") or 0),
            float(cc.get("rating") or 0),
        )

        known_metrics = {"potd_verified", "total_solved", "streak_days", "best_rating"}
        for d in defs:
            metric = d.get("metric")
            if metric not in known_metrics or not d.get("id"):
                continue
            try:
                threshold = float(d.get("threshold") or 0)
            except (TypeError, ValueError):
                continue
            if threshold <= 0:
                continue
            curr_val: float = 0
            if metric == "potd_verified":
                curr_val = verified_potds
            elif metric == "total_solved":
                curr_val = total_solved
            elif metric == "streak_days":
                curr_val = streak
            elif metric == "best_rating":
                curr_val = best_rating

            if curr_val >= threshold:
                unlocked = await self.repo.unlock_achievement(member_id, d["id"])
                if unlocked:
                    await self.repo.create_notification(
                        {
                            "recipientId": member_id,
                            "type": "achievement",
                            "title": f"Achievement Unlocked: {d.get('title') or d['id']}",
                            "message": d.get("description") or "Milestone achieved!",
                            "link": "/achievements",
                        }
                    )

    async def sync_contests(
        self,
        *,
        date_str: Optional[str] = None,
        platform: Optional[str] = None,
        contest_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Lightweight contest-only sync targeting a specific date, platform, or contestId/URL."""
        inferred_platform, parsed_id, parsed_slug = parse_contest_identifier(contest_id)
        has_specific_contest = bool(parsed_id or parsed_slug)
        target_date = (
            date_str.strip()
            if date_str and date_str.strip()
            else (None if has_specific_contest else datetime.now(timezone.utc).strftime("%Y-%m-%d"))
        )

        raw_plat = (platform or "").strip().lower()
        platform_map = {
            "leetcode": "LeetCode",
            "codeforces": "Codeforces",
            "codechef": "CodeChef",
        }
        if raw_plat in platform_map:
            platforms_to_sync = [platform_map[raw_plat]]
            norm_platform: Optional[str] = platform_map[raw_plat]
        elif raw_plat == "acm":
            platforms_to_sync = []
            norm_platform = "ACM"
        elif inferred_platform:
            platforms_to_sync = [inferred_platform]
            norm_platform = inferred_platform
        else:
            platforms_to_sync = ["Codeforces", "LeetCode", "CodeChef"]
            norm_platform = None

        members, mentors, cores, settings = await asyncio.gather(
            self.repo.get_members(),
            self.repo.get_mentors(),
            self.repo.get_core_users(),
            self.repo.get_platform_settings(),
        )
        integrations = settings.get("integrationsEnabled") or {}

        users_by_id: Dict[str, Dict[str, Any]] = {}
        for group in (members, mentors, cores):
            for u in group:
                if u.get("status", "active") == "active" and u.get("id") not in users_by_id:
                    users_by_id[u["id"]] = u

        all_records: List[Dict[str, Any]] = []
        errors: List[str] = []

        normalized_slug = _normalize_contest_text(parsed_slug) if parsed_slug else None

        def _matches_target(rec: Dict[str, Any]) -> bool:
            if normalized_slug:
                return _normalize_contest_text(str(rec.get("contestName", ""))) == normalized_slug
            if parsed_id:
                rec_cid = str(rec.get("contestId", ""))
                if rec_cid.lower() == parsed_id.lower():
                    return True
                if (
                    rec.get("platform") == "CodeChef"
                    and len(parsed_id) >= 4
                    and rec_cid.lower().startswith(parsed_id.lower())
                    and len(rec_cid) == len(parsed_id) + 1
                    and rec_cid[-1].isalpha()
                ):
                    return True
                return False
            if target_date and rec.get("date") != target_date:
                return False
            return True

        # 1. Codeforces: 1-2 API calls for the entire club
        if "Codeforces" in platforms_to_sync and bool(integrations.get("codeforces", True)):
            cf_handles = {
                uid: (u.get("platforms") or {}).get("codeforces", "").strip()
                for uid, u in users_by_id.items()
                if (u.get("platforms") or {}).get("codeforces")
            }
            if cf_handles:
                try:
                    cf_res = await _fetch_with_retry(
                        lambda: self.codeforces.fetch_club_contests(
                            cf_handles,
                            self.allow_live_cp_fetch,
                            date_str=target_date,
                            contest_id=parsed_id,
                        )
                    )
                    all_records.extend(cf_res.get("contests") or [])
                    errors.extend(cf_res.get("errors") or [])
                except Exception as err:
                    errors.append(f"Codeforces: {err}")

        # 2. LeetCode: tiny userContestRankingHistory-only query with bounded concurrency
        if "LeetCode" in platforms_to_sync and bool(integrations.get("leetcode", True)):
            lc_targets = [
                (uid, (u.get("platforms") or {}).get("leetcode", "").strip())
                for uid, u in users_by_id.items()
                if (u.get("platforms") or {}).get("leetcode")
            ]
            sem = asyncio.Semaphore(5)

            async def _fetch_lc(uid: str, handle: str) -> None:
                async with sem:
                    try:
                        rows = await _fetch_with_retry(
                            lambda: self.leetcode.fetch_contest_history(
                                handle, uid, self.allow_live_cp_fetch
                            )
                        )
                        all_records.extend(r for r in rows if _matches_target(r))
                    except Exception as err:
                        errors.append(f"LeetCode ({handle}): {err}")

            if lc_targets:
                await asyncio.gather(*(_fetch_lc(uid, h) for uid, h in lc_targets))

        # 3. CodeChef: profile-only HTML fetch (all_rating) spaced gently
        if "CodeChef" in platforms_to_sync and bool(integrations.get("codechef", True)):
            cc_targets = [
                (uid, (u.get("platforms") or {}).get("codechef", "").strip())
                for uid, u in users_by_id.items()
                if (u.get("platforms") or {}).get("codechef")
            ]
            for idx, (uid, handle) in enumerate(cc_targets):
                if idx and self.allow_live_cp_fetch:
                    await asyncio.sleep(0.5)
                try:
                    rows = await _fetch_with_retry(
                        lambda: self.codechef.fetch_contest_history(
                            handle, uid, self.allow_live_cp_fetch
                        )
                    )
                    all_records.extend(r for r in rows if _matches_target(r))
                except Exception as err:
                    errors.append(f"CodeChef ({handle}): {err}")

        if all_records:
            await self.repo.append_contests(all_records, replace_existing=True)

        matched_dates = sorted({r["date"] for r in all_records}, reverse=True)
        unique_contests = len({f"{r['platform']}:{r['contestId']}" for r in all_records})

        return {
            "success": len(errors) == 0,
            "date": target_date,
            "platform": norm_platform,
            "contestId": parsed_id or parsed_slug,
            "liveEnabled": self.allow_live_cp_fetch,
            "platformsSynced": platforms_to_sync,
            "syncedContestsCount": unique_contests,
            "participantsRecorded": len(all_records),
            "matchedDates": matched_dates,
            "errors": errors,
        }
