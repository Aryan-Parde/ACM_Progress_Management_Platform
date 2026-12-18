from __future__ import annotations

import asyncio
import math
import re
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from .audit_service import AuditService
from .data_repository import DataRepository


def _normalize_title(title: str) -> str:
    return re.sub(r"[^a-z0-9]", "", title.lower())


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def extract_leetcode_slug(url: str) -> Optional[str]:
    m = re.search(r"^https?://(?:www\.)?leetcode\.com/problems/([^/?#]+)", url, re.I)
    return m.group(1).lower() if m else None


def extract_codeforces_key(url: str) -> Optional[Tuple[int, str]]:
    m = re.search(
        r"^https?://(?:www\.)?codeforces\.com/problemset/problem/(\d+)/([A-Za-z0-9]+)",
        url,
        re.I,
    ) or re.search(
        r"^https?://(?:www\.)?codeforces\.com/(?:contest|gym)/(\d+)/problem/([A-Za-z0-9]+)",
        url,
        re.I,
    )
    if not m:
        return None
    return (int(m.group(1)), m.group(2).upper())


def extract_codechef_code(url: str) -> Optional[str]:
    m = re.search(
        r"^https?://(?:www\.)?codechef\.com/(?:[^/]+/)?problems/([A-Z0-9_]+)",
        url,
        re.I,
    )
    return m.group(1).upper() if m else None


def _parse_ist_date_ms(value: str) -> Optional[float]:
    try:
        if re.search(r"(Z|[+-]\d{2}:\d{2})$", value):
            return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp() * 1000.0
        return datetime.fromisoformat(f"{value}+05:30").timestamp() * 1000.0
    except ValueError:
        return None


def find_matching_submission_for_potd(
    potd: Dict[str, Any], profile: Dict[str, Any]
) -> Optional[Dict[str, Any]]:
    deadline_ms = _parse_ist_date_ms(potd["deadline"])
    norm_potd_title = _normalize_title(potd["title"])

    # 1. LeetCode
    lc_slug = extract_leetcode_slug(potd["url"])
    lc_recent = (profile.get("leetcode") or {}).get("recentSubmissions") or []
    if (potd.get("platform") == "LeetCode" or lc_slug is not None) and lc_recent:
        matches: List[Tuple[float, Dict[str, Any]]] = []
        for sub in lc_recent:
            ms = float(sub["timestamp"]) * 1000.0
            if not math.isfinite(ms):
                continue
            if (lc_slug and sub.get("titleSlug", "").lower() == lc_slug) or (
                _normalize_title(sub.get("title", "")) == norm_potd_title
            ):
                matches.append((ms, sub))
        matches.sort(key=lambda pair: pair[0], reverse=True)
        if matches:
            ms, sub = matches[0]
            sub_id = str(sub["id"]) if sub.get("id") else None
            return {
                "platform": "LeetCode",
                "submissionId": sub_id,
                "proofUrl": (
                    f"https://leetcode.com/submissions/detail/{sub_id}/"
                    if sub_id
                    else f"https://leetcode.com/problems/{sub['titleSlug']}/"
                ),
                "submittedAt": datetime.fromtimestamp(
                    ms / 1000.0, tz=timezone.utc
                )
                .isoformat()
                .replace("+00:00", "Z"),
                "lang": sub.get("lang"),
                "isLate": deadline_ms is not None and ms > deadline_ms,
            }

    # 2. Codeforces
    cf_key = extract_codeforces_key(potd["url"])
    cf_recent = (profile.get("codeforces") or {}).get("recentAccepted") or []
    if (potd.get("platform") == "Codeforces" or cf_key is not None) and cf_recent:
        matches_cf: List[Tuple[float, Dict[str, Any]]] = []
        for sub in cf_recent:
            ms = float(sub["timestamp"]) * 1000.0
            if not math.isfinite(ms):
                continue
            if (
                cf_key
                and sub.get("contestId") == cf_key[0]
                and str(sub.get("index", "")).upper() == cf_key[1]
            ) or _normalize_title(sub.get("title", "")) == norm_potd_title:
                matches_cf.append((ms, sub))
        matches_cf.sort(key=lambda pair: pair[0], reverse=True)
        if matches_cf:
            ms, sub = matches_cf[0]
            sub_id = str(sub["id"]) if sub.get("id") else None
            return {
                "platform": "Codeforces",
                "submissionId": sub_id,
                "proofUrl": sub.get("url") or potd["url"],
                "submittedAt": datetime.fromtimestamp(
                    ms / 1000.0, tz=timezone.utc
                )
                .isoformat()
                .replace("+00:00", "Z"),
                "lang": sub.get("lang"),
                "isLate": deadline_ms is not None and ms > deadline_ms,
            }

    # 3. CodeChef
    cc_code = extract_codechef_code(potd["url"])
    if (potd.get("platform") == "CodeChef" or cc_code is not None) and cc_code:
        cc_prof = profile.get("codechef") or {}
        cc_recent = cc_prof.get("recentAccepted") or []
        if cc_recent:
            matches_cc = [
                (float(sub["timestamp"]) * 1000.0, sub)
                for sub in cc_recent
                if math.isfinite(float(sub["timestamp"]) * 1000.0)
                and str(sub.get("problemCode", "")).upper() == cc_code
            ]
            matches_cc.sort(key=lambda pair: pair[0], reverse=True)
            if matches_cc:
                ms, sub = matches_cc[0]
                cc_url = sub.get("url") or potd["url"]
                sub_id = str(sub["submissionId"]) if sub.get("submissionId") else None
                if not sub_id and cc_url:
                    m_cc = re.search(r"/viewsolution/(\d+)", cc_url, re.I)
                    if m_cc:
                        sub_id = m_cc.group(1)
                return {
                    "platform": "CodeChef",
                    "submissionId": sub_id,
                    "proofUrl": cc_url,
                    "submittedAt": datetime.fromtimestamp(
                        ms / 1000.0, tz=timezone.utc
                    )
                    .isoformat()
                    .replace("+00:00", "Z"),
                    "lang": sub.get("lang"),
                    "isLate": deadline_ms is not None and ms > deadline_ms,
                }

    return None


class PotdAutoDetectService:
    def __init__(
        self, repo: DataRepository, audit: Optional[AuditService] = None
    ) -> None:
        self.repo = repo
        self.audit = audit

    async def detect_for_member(
        self,
        member_id: str,
        profile: Dict[str, Any],
        target_date: Optional[str] = None,
    ) -> Dict[str, Any]:
        potd_history, existing_subs, member = await asyncio.gather(
            self.repo.get_potd_history(),
            self.repo.get_member_submissions(member_id),
            self.repo.get_member_by_id(member_id),
        )

        ist_now = datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)
        today_str = ist_now.strftime("%Y-%m-%d")
        min_window_date = (ist_now - timedelta(days=2)).strftime("%Y-%m-%d")

        candidates = [
            p
            for p in potd_history
            if (
                p.get("date") == target_date and p.get("status") == "published"
                if target_date
                else p.get("status") == "published"
                and min_window_date <= str(p.get("date", "")) <= today_str
            )
        ]
        if not candidates:
            return {"detected": [], "alreadyVerified": [], "alreadyPending": [], "checkedPotds": 0}

        sub_by_potd = {s["potdId"]: s for s in existing_subs}
        detected: List[Dict[str, Any]] = []
        already_verified: List[Dict[str, Any]] = []
        already_pending: List[Dict[str, Any]] = []
        updated_subs = list(existing_subs)

        for potd in candidates:
            prev = sub_by_potd.get(potd["id"])
            if prev and prev.get("status") in ("Verified", "Rejected"):
                if prev.get("status") == "Verified":
                    already_verified.append(prev)
                continue
            if prev and prev.get("autoDetected") and prev.get("status") == "Submitted":
                if prev.get("isLate"):
                    already_pending.append(prev)
                    continue
                upgraded = {
                    **prev,
                    "status": "Verified",
                    "verifiedBy": "system:auto-detect",
                    "verifiedAt": _utc_now_iso(),
                    "verifierComment": prev.get("verifierComment")
                    or f"Auto-detected accepted submission on {prev.get('detectedPlatform') or potd.get('platform')}",
                }
                updated_subs = [upgraded] + [
                    s for s in updated_subs if s.get("potdId") != potd["id"]
                ]
                detected.append(upgraded)
                continue
            if (
                prev
                and prev.get("status") == "Late"
                and prev.get("autoDetected")
                and prev.get("submissionId")
            ):
                already_pending.append(prev)
                continue

            match = find_matching_submission_for_potd(potd, profile)
            if not match:
                continue

            lang_suffix = f" ({match['lang']})" if match.get("lang") else ""
            status = "Late" if match["isLate"] else "Verified"
            next_sub = {
                "id": prev["id"] if prev else f"sub-{uuid.uuid4().hex[:8]}",
                "potdId": potd["id"],
                "date": potd["date"],
                "memberId": member_id,
                "potdTitle": potd["title"],
                "status": status,
                "submissionId": match.get("submissionId"),
                "proofUrl": match["proofUrl"],
                "notes": (
                    (prev.get("notes") if prev else None)
                    or f"Auto-detected from {match['platform']}{lang_suffix}"
                ),
                "submittedAt": match["submittedAt"],
                "verifiedBy": None if match["isLate"] else "system:auto-detect",
                "verifiedAt": None if match["isLate"] else _utc_now_iso(),
                "verifierComment": (
                    None
                    if match["isLate"]
                    else f"Auto-detected accepted submission on {match['platform']}"
                ),
                "isLate": match["isLate"],
                "autoDetected": True,
                "detectedPlatform": match["platform"],
            }

            updated_subs = [next_sub] + [
                s for s in updated_subs if s.get("potdId") != potd["id"]
            ]
            detected.append(next_sub)

            await self.repo.create_notification(
                {
                    "recipientId": member_id,
                    "type": "potd_verified" if status == "Verified" else "potd_submitted",
                    "title": f"POTD Auto-Detected: {potd['title']}",
                    "message": (
                        f"Your accepted {match['platform']} submission for "
                        f"{potd['date']} was automatically detected and marked as {status}."
                    ),
                    "link": "/potd",
                }
            )
            if status != "Verified" and member and member.get("mentorId"):
                await self.repo.create_notification(
                    {
                        "recipientId": member["mentorId"],
                        "type": "potd_submitted",
                        "title": f"POTD Verification Needed: {member.get('name', member_id)}",
                        "message": (
                            f"{member.get('name', member_id)}'s accepted {match['platform']} "
                            f"submission for {potd['title']} ({potd['date']}) was auto-detected "
                            "and is awaiting your verification."
                        ),
                        "link": "/potd",
                    }
                )
            if self.audit and member:
                await self.audit.log(
                    member,
                    "potd.auto_detect",
                    "submission",
                    next_sub["id"],
                    {
                        "potdId": potd["id"],
                        "platform": match["platform"],
                        "isLate": match["isLate"],
                    },
                )

        if detected:
            await self.repo.save_member_submissions(member_id, updated_subs)

        return {
            "detected": detected,
            "alreadyVerified": already_verified,
            "alreadyPending": already_pending,
            "checkedPotds": len(candidates),
        }
