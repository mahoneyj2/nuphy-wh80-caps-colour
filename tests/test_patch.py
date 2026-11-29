"""Patcher tests with a synthetic fixture; never include a vendor image in git."""
import copy
import io
import unittest
import zipfile

from _helpers import RED_AFTER, SLOT_OFFSET, make_manifest, make_stock
from wh80caps.patcher import PatchError, apply_colour, extract_stock, sha256


class TestPatcher(unittest.TestCase):
    def setUp(self):
        self.stock = make_stock()
        self.m = make_manifest(self.stock)

    def test_exact_red_patch(self):
        r = apply_colour(self.stock, self.m, (255, 0, 0))
        self.assertEqual(r.slot_after, RED_AFTER)
        self.assertEqual(r.changed_bytes, 6)
        self.assertEqual(r.candidate_sha256, self.m["presets"][0]["patched_sha256"])
        self.assertTrue(r.hardware_tested)
        self.assertEqual(r.preset, "red")
        self.assertEqual(len(r.candidate), len(self.stock))
        diffs = [i for i, (a, b) in enumerate(zip(self.stock, r.candidate)) if a != b]
        self.assertTrue(all(SLOT_OFFSET <= i < SLOT_OFFSET + 10 for i in diffs))

    def test_generated_colour_is_untested(self):
        r = apply_colour(self.stock, self.m, (0, 255, 0))
        self.assertFalse(r.hardware_tested)
        self.assertIsNone(r.preset)

    def test_stock_colour_is_a_no_op(self):
        r = apply_colour(self.stock, self.m, (15, 232, 251))
        self.assertEqual(r.candidate, self.stock)
        self.assertEqual(r.changed_bytes, 0)

    def test_wrong_input(self):
        red = apply_colour(self.stock, self.m, (255, 0, 0)).candidate
        for bad in (b"wrong", self.stock[:-1], b"!" + self.stock[1:], red, self.stock + b"\0"):
            with self.assertRaises(PatchError):
                apply_colour(bad, self.m, (255, 0, 0))

    def test_wrong_expected_bytes(self):
        m = copy.deepcopy(self.m)
        m["slot"]["file_offset"] = SLOT_OFFSET + 2
        with self.assertRaisesRegex(PatchError, "instruction bytes"):
            apply_colour(self.stock, m, (255, 0, 0))

    def test_pattern_must_be_unique(self):
        stock = bytearray(self.stock)
        stock[100:110] = bytes.fromhex(self.m["slot"]["before_hex"])
        stock = bytes(stock)
        m = make_manifest(stock)
        with self.assertRaisesRegex(PatchError, "not unique"):
            apply_colour(stock, m, (255, 0, 0))

    def test_wrong_output_digest(self):
        m = copy.deepcopy(self.m)
        m["presets"][0]["patched_sha256"] = "0" * 64
        with self.assertRaisesRegex(PatchError, "SHA-256 mismatch"):
            apply_colour(self.stock, m, (255, 0, 0))

    def test_preset_planner_disagreement(self):
        m = copy.deepcopy(self.m)
        m["presets"][0]["after_hex"] = "1305f00f930500000146"
        with self.assertRaisesRegex(PatchError, "differs from the pinned preset"):
            apply_colour(self.stock, m, (255, 0, 0))

    def test_unrepresentable(self):
        with self.assertRaisesRegex(PatchError, "cannot be encoded"):
            apply_colour(self.stock, self.m, (255, 105, 180))

    def test_zip_input(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr(self.m["stock"]["archive_member"], self.stock)
            z.writestr("readme.txt", "x")
        self.assertEqual(extract_stock(buf.getvalue(), self.m), self.stock)
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("other.bin", self.stock)
        with self.assertRaisesRegex(PatchError, "does not contain"):
            extract_stock(buf.getvalue(), self.m)

    def test_input_not_mutated(self):
        before = sha256(self.stock)
        apply_colour(self.stock, self.m, (255, 0, 0))
        self.assertEqual(sha256(self.stock), before)


if __name__ == "__main__":
    unittest.main()
