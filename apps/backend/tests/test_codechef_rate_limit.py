from __future__ import annotations

import asyncio
import unittest
from unittest import mock

import httpx

from app.integrations import codechef as cc

RECENT_CONTENT = (
    "<table><tbody><tr>"
    "<td><span class='tooltiptext'>5 min ago</span></td>"
    "<td><a href='/problems/DOMSWAP'>DOMSWAP</a></td>"
    "<td><span title='accepted'>AC</span></td>"
    "<td>C++</td><td><a href='/viewsolution/1'>View</a></td>"
    "</tr></tbody></table>"
)
EXISTING = {"username": "someone", "rating": 1484, "stars": "2★", "solvedCount": 116}


def run_with_fake_codechef(handler, existing=EXISTING):
    """Run fetch_profile against a fake CodeChef; sleeps are skipped."""
    real_client = httpx.AsyncClient

    def fake_client(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(handler)
        return real_client(*args, **kwargs)

    async def no_sleep(_s):
        return None

    with mock.patch.object(cc.httpx, "AsyncClient", fake_client), mock.patch.object(
        cc.asyncio, "sleep", no_sleep
    ):
        return asyncio.run(
            cc.CodeChefClient().fetch_profile("someone", "member-x", existing, True)
        )


class TestCodeChefRateLimit(unittest.TestCase):
    def test_backs_off_on_429_then_succeeds(self) -> None:
        calls = {"profile": 0}

        def handler(request: httpx.Request) -> httpx.Response:
            if request.url.path.startswith("/users/"):
                calls["profile"] += 1
                if calls["profile"] < 3:
                    return httpx.Response(429, headers={"retry-after": "1"})
                return httpx.Response(200, text="<html>Total Problems Solved: 120</html>")
            return httpx.Response(200, json={"content": RECENT_CONTENT})

        res = run_with_fake_codechef(handler)
        self.assertEqual(calls["profile"], 3)
        self.assertEqual(res["stats"]["syncStatus"], "ok")
        self.assertEqual(res["stats"]["solvedCount"], 120)

    def test_profile_blocked_keeps_recent_activity(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            if request.url.path.startswith("/users/"):
                return httpx.Response(429)
            return httpx.Response(200, json={"content": RECENT_CONTENT})

        res = run_with_fake_codechef(handler)
        stats = res["stats"]
        self.assertEqual(stats["syncStatus"], "error")
        self.assertIn("rate-limiting", stats["lastError"])
        self.assertEqual(stats["rating"], 1484)          # previous value kept
        self.assertTrue(stats["solvedByDate"])           # recent activity saved

    def test_everything_blocked_raises_clear_error(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(429)

        with self.assertRaises(RuntimeError) as ctx:
            run_with_fake_codechef(handler)
        self.assertIn("rate-limiting", str(ctx.exception))
        # Not phrased as "HTTP 429", so the sync service doesn't retry it again.
        self.assertNotIn("HTTP 429", str(ctx.exception))

    def test_unknown_user_is_not_found(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(404)

        with self.assertRaises(RuntimeError) as ctx:
            run_with_fake_codechef(handler)
        self.assertIn("not found", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
