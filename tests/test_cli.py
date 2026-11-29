"""CLI behaviour, including the opt-in integration test against the real image.

Set WH80_STOCK_BIN=/path/to/WH80_V123_CS_0CCE999C_20261029.bin (or the NuPhy .zip)
to run the integration tests. The image is never committed.
"""
import contextlib
import io
import json
import os
import tempfile
import unittest
from pathlib import Path

from _helpers import CONFIG_VECTORS
from wh80caps import cli

STOCK = os.environ.get("WH80_STOCK_BIN")


def run(*argv):
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        rc = cli.main(list(argv))
    return rc, out.getvalue(), err.getvalue()


class TestCliOffline(unittest.TestCase):
    def test_colour_command(self):
        rc, out, _ = run("colour", "red")
        self.assertEqual(rc, 0)
        self.assertIn("13 06 00 00 13 05 f0 0f 81 45", out)
        self.assertIn("Hardware tested: YES", out)
        rc, out, _ = run("color", "#FF69B4")
        self.assertIn("Does NOT fit", out)
        self.assertIn("#DA69DA", out)
        self.assertIn("Hardware tested: NO", run("colour", "green")[1])

    def test_unknown_image_refused(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "x.bin"
            p.write_bytes(b"not firmware")
            rc, _, err = run(str(p))
            self.assertEqual(rc, 1)
            self.assertIn("not a known official stock image", err)
            self.assertFalse((Path(d) / "out.bin").exists())

    def test_manifests_listing(self):
        rc, out, _ = run("manifests")
        self.assertEqual(rc, 0)
        self.assertIn("wh80-v123", out)
        self.assertIn("flash_enabled=false", out)

    def test_backup_commands(self):
        with tempfile.TemporaryDirectory() as d:
            a = Path(d) / "a.json"
            a.write_text(json.dumps(CONFIG_VECTORS["cfg"]))
            rc, out, _ = run("check-backup", str(a))
            self.assertEqual(rc, 0)
            self.assertIn("33 field checksums OK", out)
            self.assertIn(CONFIG_VECTORS["fingerprint"], out)
            rc, out, _ = run("compare-backups", str(a), str(a))
            self.assertEqual(rc, 0)
            b = Path(d) / "b.json"
            b.write_text(json.dumps(CONFIG_VECTORS["cfg"][:2]))
            rc, _, err = run("check-backup", str(b))
            self.assertEqual(rc, 1)
            self.assertIn("3 configuration profiles", err)


@unittest.skipUnless(STOCK, "set WH80_STOCK_BIN to the official V123 image to run")
class TestCliRealImage(unittest.TestCase):
    def test_dry_run_red_matches_pinned_hash(self):
        rc, out, _ = run(STOCK)
        self.assertEqual(rc, 0, out)
        self.assertIn("6b6895791693d74320fdb02c0744afe022ad7acb09ae6d58012469fefaa2d789", out)
        self.assertIn("Bytes changed   : 6", out)
        self.assertIn("Dry run", out)

    def test_output_exclusive_create(self):
        with tempfile.TemporaryDirectory() as d:
            out_path = Path(d) / "cand.bin"
            rc, _, _ = run("patch", STOCK, "--colour", "red", "--output", str(out_path))
            self.assertEqual(rc, 0)
            import hashlib
            self.assertEqual(hashlib.sha256(out_path.read_bytes()).hexdigest(),
                             "6b6895791693d74320fdb02c0744afe022ad7acb09ae6d58012469fefaa2d789")
            rc, _, err = run("patch", STOCK, "--output", str(out_path))
            self.assertEqual(rc, 1, "must never overwrite")
            rc, _, err = run("patch", STOCK, "--output", STOCK)
            self.assertEqual(rc, 1, "must never overwrite the stock image")

    def test_inspect(self):
        rc, out, _ = run("inspect", STOCK, "--context", "16")
        self.assertEqual(rc, 0)
        self.assertIn("addi a2, zero, 251", out)
        self.assertIn("jal ra, 0x1021a", out)
        self.assertIn("Pattern occurrences: 1", out)
        self.assertIn("(all-alignment sweep): none", out)

    def test_custom_colour_and_nearest(self):
        rc, out, _ = run("patch", STOCK, "--colour", "#00FF00")
        self.assertEqual(rc, 0)
        self.assertIn("NO - generated candidate", out)
        rc, _, err = run("patch", STOCK, "--colour", "#FF69B4")
        self.assertEqual(rc, 1)
        self.assertIn("Nearest that fits: #DA69DA", err)
        rc, out, _ = run("patch", STOCK, "--colour", "#FF69B4", "--nearest")
        self.assertEqual(rc, 0)
        self.assertIn("#DA69DA", out)


if __name__ == "__main__":
    unittest.main()
