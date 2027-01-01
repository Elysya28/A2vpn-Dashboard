import unittest

from app.db.models import UserStatus
from app.telegram.handlers.bot_helpers import remaining_active_label

NOW = 1_800_000_000
DAY = 86400


class RemainingActiveLabelTest(unittest.TestCase):
    def test_active_days(self):
        self.assertEqual(
            remaining_active_label(UserStatus.active, NOW + 30 * DAY, now_ts=NOW),
            "sisa 30 hari",
        )
        # Whole days, matching the detail page "X hari lagi" counting.
        self.assertEqual(
            remaining_active_label(
                UserStatus.active, NOW + 10 * DAY + 3600, now_ts=NOW
            ),
            "sisa 10 hari",
        )

    def test_under_a_day(self):
        self.assertEqual(
            remaining_active_label(UserStatus.active, NOW + 5 * 3600, now_ts=NOW),
            "sisa 5 jam",
        )
        self.assertEqual(
            remaining_active_label(UserStatus.active, NOW + 1800, now_ts=NOW),
            "sisa <1 jam",
        )

    def test_forever(self):
        for expire in (0, None):
            self.assertEqual(
                remaining_active_label(UserStatus.active, expire, now_ts=NOW),
                "selamanya",
            )

    def test_expired(self):
        self.assertEqual(
            remaining_active_label(UserStatus.expired, NOW - DAY, now_ts=NOW),
            "expired",
        )
        self.assertEqual(
            remaining_active_label(UserStatus.active, NOW - 3600, now_ts=NOW),
            "expired",
        )

    def test_on_hold(self):
        self.assertEqual(
            remaining_active_label(
                UserStatus.on_hold, None, 30 * DAY, now_ts=NOW
            ),
            "on-hold 30 hari",
        )
        self.assertEqual(
            remaining_active_label(UserStatus.on_hold, None, 5 * 3600, now_ts=NOW),
            "on-hold 5 jam",
        )
        self.assertEqual(
            remaining_active_label(UserStatus.on_hold, None, None, now_ts=NOW),
            "on-hold",
        )


if __name__ == "__main__":
    unittest.main()
