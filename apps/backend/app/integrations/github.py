"""GitHub development stats for the Development view.

- Daily contributions come from the public page github.com/users/<name>/contributions
  (the same calendar GitHub shows on a profile). It needs no token.
- Languages and stars come from the public repos API; commit, PR and issue
  counts from the search API. These work without a token but GitHub allows
  only 60 API calls an hour (search: 10 a minute) per server IP. Set
  GITHUB_STATS_TOKEN (or GITHUB_TOKEN) to raise that to 5,000 an hour.
  When a call fails, the value from the last good sync is kept.
"""

from __future__ import annotations

import asyncio
import os
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from urllib.parse import quote

import httpx

from .live_fetch import LIVE_FETCH_OFF_MSG

_DAY_RE = re.compile(
    r'<td\b[^>]*?data-date="(\d{4}-\d{2}-\d{2})"[^>]*?\bid="([^"]+)"', re.S
)
_TIP_RE = re.compile(r'<tool-tip\b[^>]*?\bfor="([^"]+)"[^>]*>\s*([^<]*)', re.S)
_COUNT_RE = re.compile(r"^\s*([\d,]+)\s+contributions?\b", re.I)

_KEPT_FIELDS = ("commits", "pullRequests", "issues", "stars", "languages", "publicRepos")


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def parse_github_contributions(html: str) -> Dict[str, int]:
    """Map each day with contributions to its count ("No contributions" days are left out)."""
    tips = {}
    for cell_id, text in _TIP_RE.findall(html):
        m = _COUNT_RE.match(text)
        tips[cell_id] = int(m.group(1).replace(",", "")) if m else 0
    out: Dict[str, int] = {}
    for date, cell_id in _DAY_RE.findall(html):
        count = tips.get(cell_id, 0)
        if count > 0:
            out[date] = count
    return out


def summarize_repos(repos: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Stars and language share (by repo size) across the user's own, non-fork repos."""
    own = [r for r in repos if not r.get("fork")]
    by_lang: Dict[str, int] = {}
    for r in own:
        lang = r.get("language")
        if lang:
            by_lang[lang] = by_lang.get(lang, 0) + max(int(r.get("size") or 0), 1)
    total = sum(by_lang.values())
    languages = [
        {"name": name, "percent": round(size * 100.0 / total, 1)}
        for name, size in sorted(by_lang.items(), key=lambda kv: kv[1], reverse=True)
    ]
    return {
        "stars": sum(int(r.get("stargazers_count") or 0) for r in own),
        "publicRepos": len(own),
        "languages": languages,
    }


_GH_HANDLE_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$")
_NEXT_LINK_RE = re.compile(r'<([^>]+)>;\s*rel="next"', re.I)


def _safe_json(res: httpx.Response) -> Any:
    try:
        return res.json()
    except Exception:
        return None


class GitHubClient:
    web_url = "https://github.com"
    api_url = "https://api.github.com"

    def __init__(self, token: Optional[str] = None) -> None:
        # Never fall back to write-scoped GITHUB_TOKEN used by GitHub storage.
        self.token = token if token is not None else (os.getenv("GITHUB_STATS_TOKEN") or "")

    def _api_headers(self) -> Dict[str, str]:
        headers = {
            "Accept": "application/vnd.github+json",
            "User-Agent": "acm-codehub",
        }
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        return headers

    async def fetch_profile(
        self,
        handle: str,
        member_id: str,
        existing: Optional[Dict[str, Any]],
        allow_live_fetch: bool,
    ) -> Dict[str, Any]:
        prev = existing or {}
        if not allow_live_fetch:
            return {
                "stats": {
                    **prev,
                    "username": handle,
                    "syncStatus": "error",
                    "lastError": LIVE_FETCH_OFF_MSG,
                },
                "contests": [],
            }

        cleaned_handle = (handle or "").strip()
        if not _GH_HANDLE_RE.fullmatch(cleaned_handle):
            raise RuntimeError(f'Invalid GitHub username "{handle}"')
        user = quote(cleaned_handle, safe="")
        year = datetime.now(timezone.utc).year
        web_headers = {"User-Agent": "Mozilla/5.0 (compatible; acm-codehub)"}
        api = self._api_headers()
        search = f"{self.api_url}/search"
        async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as client:
            results = await asyncio.gather(
                client.get(f"{self.web_url}/users/{user}/contributions", headers=web_headers),
                client.get(
                    f"{self.web_url}/users/{user}/contributions"
                    f"?from={year - 1}-01-01&to={year - 1}-12-31",
                    headers=web_headers,
                ),
                client.get(
                    f"{self.api_url}/users/{user}/repos?per_page=100&type=owner&sort=pushed",
                    headers=api,
                ),
                return_exceptions=True,
            )
            repos_res = results[2]
            all_repos: Optional[List[Dict[str, Any]]] = None
            if isinstance(repos_res, httpx.Response) and repos_res.status_code == 200:
                first_body = _safe_json(repos_res)
                if isinstance(first_body, list):
                    all_repos = list(first_body)
                    next_res = repos_res
                    for _ in range(4):
                        link = next_res.headers.get("link") or ""
                        m = _NEXT_LINK_RE.search(link)
                        if not m:
                            break
                        next_url = m.group(1)
                        if not next_url.startswith(f"{self.api_url}/"):
                            break
                        try:
                            page_res = await client.get(next_url, headers=api)
                        except httpx.HTTPError:
                            break
                        if page_res.status_code != 200:
                            break
                        page_body = _safe_json(page_res)
                        if not isinstance(page_body, list) or not page_body:
                            break
                        all_repos.extend(page_body)
                        next_res = page_res
            # GitHub refuses search calls sent at the same moment, so these go
            # one after another.
            searches = []
            for path in (
                # fork:false so commits aren't counted again in every fork of a repo.
                f"commits?q=author%3A{user}+fork%3Afalse&per_page=1",
                f"issues?q=author%3A{user}+type%3Apr&per_page=1",
                f"issues?q=author%3A{user}+type%3Aissue&per_page=1",
            ):
                try:
                    searches.append(await client.get(f"{search}/{path}", headers=api))
                except httpx.HTTPError as err:
                    searches.append(err)
        recent, last_year, _ = results
        commits_res, prs_res, issues_res = searches

        def ok(res: Any) -> bool:
            return isinstance(res, httpx.Response) and res.status_code == 200

        if isinstance(recent, httpx.Response) and recent.status_code == 404:
            raise RuntimeError(f'GitHub user "{cleaned_handle}" not found')
        if not ok(recent):
            detail = (
                f"HTTP {recent.status_code}"
                if isinstance(recent, httpx.Response)
                else type(recent).__name__
            )
            raise RuntimeError(f"GitHub contributions unavailable ({detail})")

        same_user = (prev.get("username") or "").lower() == cleaned_handle.lower()
        # Keep days from earlier syncs so past years stay viewable.
        calendar: Dict[str, int] = dict(prev.get("calendar") if same_user else {})
        if ok(last_year):
            calendar.update(parse_github_contributions(last_year.text))
        calendar.update(parse_github_contributions(recent.text))
        calendar = {d: c for d, c in sorted(calendar.items()) if c > 0}

        stats: Dict[str, Any] = {
            "username": cleaned_handle,
            "calendar": calendar,
            "totalContributions": sum(calendar.values()),
            "activeDays": len(calendar),
        }
        for key in _KEPT_FIELDS:
            stats[key] = prev.get(key) if same_user else None

        if all_repos is not None:
            stats.update(summarize_repos(all_repos))
        for key, res in (
            ("commits", commits_res),
            ("pullRequests", prs_res),
            ("issues", issues_res),
        ):
            if ok(res):
                body = _safe_json(res)
                if isinstance(body, dict) and body.get("total_count") is not None:
                    stats[key] = int(body["total_count"])

        stats.update(
            {"lastSyncedAt": _utc_now_iso(), "syncStatus": "success", "lastError": None}
        )
        return {"stats": stats, "contests": []}
