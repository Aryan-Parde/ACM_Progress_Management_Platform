from __future__ import annotations

import asyncio
import unittest
from unittest.mock import patch

import httpx

from app.integrations.github import (
    GitHubClient,
    parse_github_contributions,
    summarize_repos,
)

# Trimmed copy of the markup github.com/users/<name>/contributions serves.
SAMPLE_HTML = """
<table><tbody><tr>
<td tabindex="0" data-ix="0" aria-selected="false" aria-describedby="contribution-graph-legend-level-1"
    style="width: 10px" data-date="2026-12-14" id="contribution-day-component-0-0" data-level="1"
    role="gridcell" data-view-component="true" class="ContributionCalendar-day"></td>
<tool-tip id="tooltip-a" for="contribution-day-component-0-0" popover="manual" data-direction="n"
    data-type="label" data-view-component="true" class="sr-only position-absolute">8 contributions on December 14th.</tool-tip>
<td data-date="2026-12-15" id="contribution-day-component-1-0" data-level="0"
    class="ContributionCalendar-day"></td>
<tool-tip id="tooltip-b" for="contribution-day-component-1-0" class="sr-only">No contributions on December 15th.</tool-tip>
<td data-date="2026-12-16" id="contribution-day-component-2-0" data-level="1"
    class="ContributionCalendar-day"></td>
<tool-tip id="tooltip-c" for="contribution-day-component-2-0" class="sr-only">1 contribution on December 16th.</tool-tip>
<td data-date="2026-12-17" id="contribution-day-component-3-0" data-level="4"
    class="ContributionCalendar-day"></td>
<tool-tip id="tooltip-d" for="contribution-day-component-3-0" class="sr-only">1,204 contributions on December 17th.</tool-tip>
</tr></tbody></table>
"""

REPOS = [
    {"name": "site", "fork": False, "language": "JavaScript", "size": 300, "stargazers_count": 2},
    {"name": "ml", "fork": False, "language": "Python", "size": 100, "stargazers_count": 1},
    {"name": "notes", "fork": False, "language": None, "size": 50, "stargazers_count": 0},
    {"name": "copied", "fork": True, "language": "Go", "size": 900, "stargazers_count": 40},
]


def _resp(url: str, status: int = 200, json=None, text: str | None = None) -> httpx.Response:
    req = httpx.Request("GET", url)
    if json is not None:
        return httpx.Response(status, json=json, request=req)
    return httpx.Response(status, text=text or "", request=req)


class ParseTests(unittest.TestCase):
    def test_reads_count_per_day(self) -> None:
        self.assertEqual(
            parse_github_contributions(SAMPLE_HTML),
            {"2026-12-14": 8, "2026-12-16": 1, "2026-12-17": 1204},
        )

    def test_repos_give_languages_and_stars_without_forks(self) -> None:
        summary = summarize_repos(REPOS)
        self.assertEqual(summary["stars"], 3)
        self.assertEqual(summary["publicRepos"], 3)
        self.assertEqual(
            summary["languages"],
            [{"name": "JavaScript", "percent": 75.0}, {"name": "Python", "percent": 25.0}],
        )


class FetchTests(unittest.TestCase):
    def _fetch(self, routes, existing=None, allow=True):
        async def fake_get(_client, url, **_kwargs):
            for key, response in routes.items():
                if key in url:
                    return response(url) if callable(response) else response
            return _resp(url, 404)

        with patch.object(httpx.AsyncClient, "get", new=fake_get):
            return asyncio.run(
                GitHubClient(token="").fetch_profile("octo", "member-001", existing, allow)
            )

    def test_full_sync(self) -> None:
        routes = {
            "/users/octo/contributions": lambda u: _resp(u, text=SAMPLE_HTML),
            "/users/octo/repos": lambda u: _resp(u, json=REPOS),
            "fork%3Afalse": lambda u: _resp(u, json={"total_count": 115}),
            "type%3Apr": lambda u: _resp(u, json={"total_count": 3}),
            "type%3Aissue": lambda u: _resp(u, json={"total_count": 0}),
        }
        stats = self._fetch(routes)["stats"]
        self.assertEqual(stats["username"], "octo")
        self.assertEqual(stats["calendar"]["2026-12-14"], 8)
        self.assertEqual(stats["totalContributions"], 8 + 1 + 1204)
        self.assertEqual(stats["activeDays"], 3)
        self.assertEqual((stats["commits"], stats["pullRequests"], stats["issues"]), (115, 3, 0))
        self.assertEqual(stats["stars"], 3)
        self.assertEqual(stats["syncStatus"], "success")

    def test_unknown_user_raises(self) -> None:
        with self.assertRaisesRegex(RuntimeError, "not found"):
            self._fetch({})

    def test_failed_extras_keep_earlier_values_and_old_days(self) -> None:
        existing = {
            "username": "octo",
            "calendar": {"2025-01-02": 5},
            "commits": 90,
            "pullRequests": 2,
            "issues": 1,
            "stars": 7,
            "languages": [{"name": "C", "percent": 100.0}],
            "publicRepos": 4,
        }
        routes = {
            "/users/octo/contributions": lambda u: _resp(u, text=SAMPLE_HTML),
            # API rate limit hit: repos and search fail
            "api.github.com": lambda u: _resp(u, 403, json={"message": "rate limit"}),
        }
        stats = self._fetch(routes, existing)["stats"]
        self.assertEqual(stats["calendar"]["2025-01-02"], 5)
        self.assertEqual(stats["calendar"]["2026-12-17"], 1204)
        self.assertEqual((stats["commits"], stats["stars"]), (90, 7))
        self.assertEqual(stats["languages"], [{"name": "C", "percent": 100.0}])
        self.assertEqual(stats["syncStatus"], "success")

    def test_live_fetch_off_keeps_existing(self) -> None:
        stats = self._fetch({}, {"username": "octo", "commits": 4}, allow=False)["stats"]
        self.assertEqual(stats["commits"], 4)
        self.assertEqual(stats["syncStatus"], "error")


if __name__ == "__main__":
    unittest.main()
