from __future__ import annotations

import unittest

from app.integrations import (
    parse_codechef_profile_html,
    parse_codechef_recent_submissions,
    parse_codechef_submission_calendar,
    parse_codechef_time,
)


class TestCodeChefClient(unittest.TestCase):
    def test_time_and_recent_submissions_parser(self) -> None:
        now_ms = 1_700_000_000_000
        self.assertEqual(parse_codechef_time("10 min ago", now_ms), 1_699_999_400)
        self.assertIsNotNone(parse_codechef_time("09:02 PM 02/12/26"))

        html = """
        <table>
          <tr>
            <td><span class='tooltiptext'>5 min ago</span></td>
            <td><a href="/problems/TWOSUM">TWOSUM</a></td>
            <td><span title='accepted'>AC</span></td>
            <td>C++17</td>
            <td><a href="/viewsolution/99901">View</a></td>
          </tr>
          <tr>
            <td><span class='tooltiptext'>2 min ago</span></td>
            <td><a href="/problems/WA_PROB">WA_PROB</a></td>
            <td><span title='wrong'>WA</span></td>
            <td>PYTH</td>
            <td></td>
          </tr>
        </table>
        """
        accepted = parse_codechef_recent_submissions(html, now_ms)
        self.assertEqual(len(accepted), 1)
        self.assertEqual(accepted[0]["problemCode"], "TWOSUM")
        self.assertEqual(accepted[0]["lang"], "C++17")
        self.assertEqual(
            accepted[0]["url"], "https://www.codechef.com/viewsolution/99901"
        )

        cal = parse_codechef_submission_calendar(html, now_ms)
        self.assertEqual(sum(cal.values()), 2)

    def test_profile_html_parser(self) -> None:
        html = """
        <script>
          var all_rating = [{"code":"START100","name":"Starters 100","rating":"1612","rank":"410","end_date":"2026-08-12 22:30:00"}];
        </script>
        <div class="rating-number">1612</div>
        <div class="rating-star">&#9733;&#9733;&#9733;</div>
        <small>Highest Rating 1650</small>
        <strong>12,345</strong> Global Rank
        <strong>1,234</strong> Country Rank
        <h3>Total Problems Solved: 145</h3>
        """
        res = parse_codechef_profile_html(html, "chef_user", "member-001", None)
        self.assertEqual(res["stats"]["rating"], 1612)
        self.assertEqual(res["stats"]["highestRating"], 1650)
        self.assertEqual(res["stats"]["stars"], "3★")
        self.assertEqual(res["stats"]["globalRank"], 12345)
        self.assertEqual(res["stats"]["countryRank"], 1234)
        self.assertEqual(res["stats"]["solvedCount"], 145)
        self.assertEqual(len(res["contests"]), 1)
