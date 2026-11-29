import base64
import copy
import hashlib
import json
import unittest

from _helpers import CONFIG_VECTORS, REAL
from wh80caps.config import ConfigError, diff_exports, load_backup_text, validate_export

C = REAL["config"]


def b64(s):
    return base64.b64encode(s.encode()).decode()


def resum(p):
    sums = {k: hashlib.sha256(p[k].encode()).hexdigest() for k in "adfhkmnprtv"}
    p["c"] = b64(json.dumps(sums, separators=(",", ":")))
    return p


class TestConfig(unittest.TestCase):
    def setUp(self):
        self.cfg = copy.deepcopy(CONFIG_VECTORS["cfg"])

    def test_valid(self):
        s = validate_export(self.cfg, C, "123")
        self.assertEqual(s["integrity_checks"], 33)
        self.assertEqual(s["fingerprint"], CONFIG_VECTORS["fingerprint"])

    def test_profile_count(self):
        for cfg in (self.cfg[:2], self.cfg + self.cfg[:1], {}, None):
            with self.assertRaisesRegex(ConfigError, "3 configuration profiles"):
                validate_export(cfg, C, "123")

    def test_stale_version(self):
        self.cfg[0]["v"] = b64("114")
        resum(self.cfg[0])
        with self.assertRaisesRegex(ConfigError, "stale export"):
            validate_export(self.cfg, C, "123")

    def test_checksum(self):
        self.cfg[2]["k"] = b64("tampered")
        with self.assertRaisesRegex(ConfigError, "Profile 3: checksum failed for field 'k'"):
            validate_export(self.cfg, C, "123")

    def test_fields(self):
        self.cfg[0]["x"] = "y"
        with self.assertRaisesRegex(ConfigError, "unexpected field set"):
            validate_export(self.cfg, C, "123")

    def test_device_type(self):
        self.cfg[1]["p"] = "12"
        resum(self.cfg[1])
        with self.assertRaisesRegex(ConfigError, "device type"):
            validate_export(self.cfg, C, "123")

    def test_bad_checksum_block(self):
        self.cfg[0]["c"] = "%%%"
        with self.assertRaisesRegex(ConfigError, "base64"):
            validate_export(self.cfg, C, "123")

    def test_diff_has_no_contents(self):
        other = copy.deepcopy(self.cfg)
        other[0]["f"] = b64("secret")
        resum(other[0])
        self.assertEqual(diff_exports(self.cfg, other, C["checked_fields"]), [(1, "f")])
        self.assertEqual(diff_exports(self.cfg, self.cfg, C["checked_fields"]), [])

    def test_load_backup_text(self):
        self.assertEqual(load_backup_text(json.dumps(self.cfg)), self.cfg)
        self.assertEqual(load_backup_text(json.dumps({"data": {"cfg": self.cfg}})), self.cfg)
        with self.assertRaises(ConfigError):
            load_backup_text("{")


if __name__ == "__main__":
    unittest.main()
