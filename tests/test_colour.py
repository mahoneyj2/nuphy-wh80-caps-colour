import unittest

from _helpers import BEFORE, VECTORS
from wh80caps.colour import nearest_representable, parse_colour, plan_slot, representable, to_hex
from wh80caps.riscv import ARG_REGS, enc_addi, enc_c_li, enc_c_mv, simulate_slot


class TestColour(unittest.TestCase):
    def test_shared_vectors(self):
        self.assertEqual(VECTORS["before_hex"], BEFORE.hex())
        for v in VECTORS["vectors"]:
            rgb = parse_colour(v["colour"])
            plan = plan_slot(rgb, BEFORE)
            self.assertEqual(plan is not None, v["fits"], v["colour"])
            if plan:
                self.assertEqual(plan.code.hex(), v["slot_hex"], v["colour"])
            near = nearest_representable(rgb)
            self.assertEqual(to_hex(near), v["nearest"])
            self.assertEqual(plan_slot(near, BEFORE).code.hex(), v["nearest_slot_hex"])

    def test_verified_red_and_stock(self):
        self.assertEqual(plan_slot((255, 0, 0), BEFORE).code.hex(), "130600001305f00f8145")
        self.assertEqual(plan_slot((15, 232, 251), BEFORE).code, BEFORE)

    def test_exhaustive_sample_round_trip(self):
        for r in range(0, 256, 17):
            for g in range(0, 256, 15):
                for b in range(0, 256, 13):
                    plan = plan_slot((r, g, b), BEFORE)
                    self.assertEqual(plan is not None, representable((r, g, b)))
                    if plan:
                        self.assertEqual(len(plan.code), 10)
                        sim = simulate_slot(plan.code)
                        self.assertEqual(tuple(sim[x] for x in ARG_REGS), (r, g, b))

    def test_parse(self):
        self.assertEqual(parse_colour("#ff0000"), (255, 0, 0))
        self.assertEqual(parse_colour("0f0"), (0, 255, 0))
        self.assertEqual(parse_colour("rgb(1, 2, 3)"), (1, 2, 3))
        self.assertEqual(parse_colour("Amber"), (255, 191, 0))
        for bad in ("", "#12345", "256,0,0", "blurple"):
            with self.assertRaises(ValueError):
                parse_colour(bad)

    def test_nearest_is_close_and_fits(self):
        for rgb in ((255, 105, 180), (100, 149, 237), (64, 128, 192)):
            near = nearest_representable(rgb)
            self.assertTrue(representable(near))
            self.assertLess(sum((a - b) ** 2 for a, b in zip(near, rgb)) ** 0.5, 64)


class TestSimulator(unittest.TestCase):
    def test_accepts_subset(self):
        code = enc_addi("a0", "zero", 1) + enc_addi("a1", "zero", 2) + enc_c_li("a2", 3)
        self.assertEqual(simulate_slot(code), {"a0": 1, "a1": 2, "a2": 3})

    def test_rejects(self):
        tail = enc_addi("a1", "zero", 2) + enc_c_li("a2", 3)
        cases = {
            "non-arg register": enc_addi("s0", "zero", 1) + tail,
            "non-zero source": enc_addi("a0", "a1", 1) + tail,
            "branch": bytes.fromhex("63000000") + tail,
            "unset": enc_addi("a0", "zero", 1) + enc_addi("a1", "zero", 2) + b"\x01\x00",
            "mv before set": enc_c_mv("a0", "a2") + enc_addi("a1", "zero", 2) + enc_addi("a2", "zero", 3),
            "truncated": enc_addi("a0", "zero", 1) + enc_addi("a1", "zero", 2) + b"\x13",
        }
        for name, code in cases.items():
            with self.assertRaises(ValueError, msg=name):
                simulate_slot(code)

    def test_encoder_ranges(self):
        for fn in (lambda: enc_c_li("a0", 32), lambda: enc_addi("a0", "zero", 4096), lambda: enc_c_li("zero", 1)):
            with self.assertRaises(ValueError):
                fn()


if __name__ == "__main__":
    unittest.main()
