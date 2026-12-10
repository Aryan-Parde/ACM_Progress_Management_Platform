import unittest

from app.integrations.codechef import parse_codechef_badges

PROFILE_SNIPPET = """
<h4>Badges</h4>
<div class='badge'>
  <div class='badge__image'>
    <img src='https://cdn.codechef.com/images/badges/contest/silver.svg' alt='Contest Contender - Silver Badge'/>
  </div>
  <div>
    <p class='badge__title'>Contest Contender - Silver Badge</p>
    <p class='badge__description'>Received for participating in <span class='badge__goal'>25</span> Contests</p>
  </div>
</div><div class='badge'>
  <div class='badge__image'>
    <img src='https://cdn.codechef.com/images/badges/problem/bronze.svg' alt='Problem Solver - Bronze Badge'/>
  </div>
  <div>
    <p class='badge__title'>Problem Solver - Bronze Badge</p>
    <p class='badge__description'>Received for solving <span class='badge__goal'>50</span> Problems</p>
  </div>
</div>
"""


class CodeChefBadgesTest(unittest.TestCase):
    def test_parses_each_badge(self):
        badges = parse_codechef_badges(PROFILE_SNIPPET)
        self.assertEqual(
            [b["name"] for b in badges],
            ["Contest Contender - Silver Badge", "Problem Solver - Bronze Badge"],
        )
        self.assertEqual(badges[0]["icon"], "https://cdn.codechef.com/images/badges/contest/silver.svg")
        self.assertEqual(badges[0]["description"], "Received for participating in 25 Contests")

    def test_empty_page_has_no_badges(self):
        self.assertEqual(parse_codechef_badges(""), [])


if __name__ == "__main__":
    unittest.main()
