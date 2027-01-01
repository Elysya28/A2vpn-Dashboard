import unittest

from app.telegram.handlers.bot_helpers import extend_expire_ts, parse_extend_days

NOW = 1_800_000_000
DAY = 86400


class ExtendExpireTest(unittest.TestCase):
    def test_parse(self):
        self.assertEqual(parse_extend_days("30"), 30)
        self.assertEqual(parse_extend_days("30 hari"), 30)
        self.assertEqual(parse_extend_days("0"), 0)
        self.assertEqual(parse_extend_days("selamanya"), 0)
        with self.assertRaises(ValueError):
            parse_extend_days("-5")
        with self.assertRaises(ValueError):
            parse_extend_days("abc")

    def test_active_remaining_plus_input(self):
        # Sisa 10 hari + input 30 = 40 hari dari sekarang.
        new, remaining = extend_expire_ts(NOW + 10 * DAY, 30, now_ts=NOW)
        self.assertEqual(new, NOW + 40 * DAY)
        self.assertEqual(remaining, 10)

    def test_expired_counts_from_now(self):
        # Expired 5 hari lalu + input 30 = 30 hari dari sekarang,
        # bukan 25 hari (tidak menambah ke tanggal lampau).
        new, remaining = extend_expire_ts(NOW - 5 * DAY, 30, now_ts=NOW)
        self.assertEqual(new, NOW + 30 * DAY)
        self.assertEqual(remaining, 0)

    def test_zero_is_forever(self):
        new, remaining = extend_expire_ts(NOW + 10 * DAY, 0, now_ts=NOW)
        self.assertEqual(new, 0)
        self.assertIsNone(remaining)

    def test_forever_stays_forever(self):
        for current in (0, None):
            new, remaining = extend_expire_ts(current, 30, now_ts=NOW)
            self.assertEqual(new, 0)
            self.assertIsNone(remaining)


if __name__ == "__main__":
    unittest.main()
