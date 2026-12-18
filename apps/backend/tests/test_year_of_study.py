from __future__ import annotations

from datetime import date
import unittest

from app.services.leaderboard_service import year_of_study

DEC_2026 = date(2026, 12, 18)
JUN_2027 = date(2027, 6, 30)
JUL_2027 = date(2027, 7, 1)


class YearOfStudyTests(unittest.TestCase):
    def test_written_year_is_used_as_is(self) -> None:
        self.assertEqual(year_of_study("1st Year", today=DEC_2026), "1st")
        self.assertEqual(year_of_study("second year", today=DEC_2026), "2nd")
        self.assertEqual(year_of_study("TY", today=DEC_2026), "3rd")
        self.assertEqual(year_of_study("4th Year", today=DEC_2026), "4th")

    def test_number_is_the_joining_year(self) -> None:
        self.assertEqual(year_of_study("2026", today=DEC_2026), "1st")
        self.assertEqual(year_of_study("2025", today=DEC_2026), "2nd")
        self.assertEqual(year_of_study("2024", today=DEC_2026), "3rd")
        self.assertEqual(year_of_study("2023", today=DEC_2026), "4th")
        self.assertEqual(year_of_study("2026-27", today=DEC_2026), "1st")

    def test_new_year_starts_in_july(self) -> None:
        self.assertEqual(year_of_study("2026", today=JUN_2027), "1st")
        self.assertEqual(year_of_study("2026", today=JUL_2027), "2nd")

    def test_future_or_graduated_years_have_no_year(self) -> None:
        self.assertIsNone(year_of_study("2027", today=DEC_2026))
        self.assertIsNone(year_of_study("2020", today=DEC_2026))

    def test_enrollment_id_then_id_prefix_are_fallbacks(self) -> None:
        self.assertEqual(
            year_of_study("", enrollment_id="BT25CSE027", today=DEC_2026), "2nd"
        )
        self.assertEqual(year_of_study(None, member_id="sy-001", today=DEC_2026), "2nd")
        self.assertIsNone(year_of_study("CSE", today=DEC_2026))


if __name__ == "__main__":
    unittest.main()
