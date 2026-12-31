from __future__ import annotations

import unittest

from app.routers.potd import _resolve_assigned_mentor


class PotdHolidayTests(unittest.TestCase):
    def _turns(self, anchor, dates):
        rotation = {"anchorDate": anchor, "mentorOrder": ["a", "b", "c"]}
        return [_resolve_assigned_mentor(d, rotation) for d in dates]

    def test_rotation_pauses_and_resumes_where_it_stopped(self):
        dates = ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05"]
        self.assertEqual(self._turns("2026-12-28", dates), ["c", None, None, None, None, "a", "b"])

    def test_anchor_on_or_after_holiday(self):
        self.assertEqual(self._turns("2026-12-31", ["2027-01-04"]), ["a"])
        self.assertEqual(self._turns("2027-01-04", ["2027-01-04", "2027-01-05"]), ["a", "b"])


if __name__ == "__main__":
    unittest.main()
