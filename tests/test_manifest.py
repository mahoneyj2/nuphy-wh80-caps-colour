import copy
import json
import unittest

from _helpers import REAL, ROOT
from wh80caps.manifest import ManifestError, load_all, validate


class TestManifests(unittest.TestCase):
    def test_all_manifests_valid(self):
        ms = load_all(research=True)
        self.assertEqual({m["id"] for m in ms}, {"wh80-v123", "wh80-v122"})
        self.assertEqual([m["id"] for m in load_all()], ["wh80-v123"], "only V123 is flash-enabled")

    def test_v2_preserves_handover_v1_values_exactly(self):
        v1 = json.loads((ROOT / "reference" / "wh80-v123-caps-red.v1.json").read_text())
        red = REAL["presets"][0]
        self.assertEqual(REAL["stock"]["archive_url"], v1["stock"]["archive_url"])
        self.assertEqual(REAL["stock"]["archive_member"], v1["stock"]["archive_member"])
        self.assertEqual(REAL["stock"]["sha256"], v1["stock"]["sha256"])
        self.assertEqual(REAL["stock"]["size_bytes"], v1["stock"]["size_bytes"])
        for k in ("file_offset", "analysis_base", "virtual_address", "before_hex", "length_bytes"):
            self.assertEqual(REAL["slot"][k], v1["patch"][k], k)
        self.assertEqual(REAL["slot"]["original_rgb"], v1["patch"]["old_rgb"])
        self.assertEqual(red["rgb"], v1["patch"]["new_rgb"])
        self.assertEqual(red["after_hex"], v1["patch"]["after_hex"])
        self.assertEqual(red["changed_bytes"], v1["patch"]["changed_bytes"])
        self.assertEqual(red["patched_sha256"], v1["patch"]["patched_sha256"])
        self.assertEqual(REAL["usb"], v1["usb"])
        for k, val in v1["updater"].items():
            self.assertEqual(REAL["updater"][k], val, k)

    def test_handover_literal_values(self):
        self.assertEqual(REAL["slot"]["file_offset"], 0xA710)
        self.assertEqual(REAL["slot"]["virtual_address"], 0xF710)
        self.assertEqual(REAL["stock"]["sha256"], "d11bbbf33ada74e1cd72644b9e9fd23022bf0685c11eb43f9135ca7ccc408970")
        self.assertEqual(REAL["presets"][0]["patched_sha256"], "6b6895791693d74320fdb02c0744afe022ad7acb09ae6d58012469fefaa2d789")

    def test_invalid_manifests_fail_closed(self):
        mutations = {
            "offset beyond image": lambda m: m["slot"].update(file_offset=m["stock"]["size_bytes"]),
            "negative offset": lambda m: m["slot"].update(file_offset=-1),
            "odd length": lambda m: m["slot"].update(length_bytes=9),
            "va mismatch": lambda m: m["slot"].update(virtual_address=0),
            "before not colour load": lambda m: m["slot"].update(before_hex="63000000630000006300"),
            "original rgb wrong": lambda m: m["slot"].update(original_rgb="#000000"),
            "preset rgb wrong": lambda m: m["presets"][0].update(rgb="#00FF00"),
            "preset changed count": lambda m: m["presets"][0].update(changed_bytes=5),
            "preset short": lambda m: m["presets"][0].update(after_hex="1306"),
            "eeprom erase": lambda m: m["updater"].update(normalized_e2prom=True),
            "unofficial origin": lambda m: m["updater"].update(origin="https://example.com"),
            "no tested preset": lambda m: m["presets"][0].update(hardware_tested=False),
            "bad sha": lambda m: m["stock"].update(sha256="XYZ"),
            "registers": lambda m: m["slot"].update(registers={"red": "a1", "green": "a0", "blue": "a2"}),
            "schema": lambda m: m.update(schema_version=1),
        }
        for name, mut in mutations.items():
            m = copy.deepcopy(REAL)
            mut(m)
            with self.assertRaises(ManifestError, msg=name):
                validate(m)


if __name__ == "__main__":
    unittest.main()
