"""Offline validation of NuPhyIO WH80 configuration exports.

Mirrors ``browser/src/config.js``. Never prints field contents: macros and
keymaps are private. Only profile numbers, field letters, counts and hashes.
"""
from __future__ import annotations

import base64
import binascii
import hashlib
import json

FIELD_NAMES = {
    "a": "custom lighting", "d": "dynamic keystrokes", "f": "function / general settings",
    "h": "macros", "k": "key matrix / keymap", "m": "mod-tap", "n": "mode name",
    "p": "device type", "r": "actuation / rapid trigger", "t": "toggle keys", "v": "firmware version",
}


class ConfigError(ValueError):
    pass


def _sha_utf8(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


def _b64text(s: str, what: str) -> str:
    try:
        return base64.b64decode(s, validate=True).decode("utf-8")
    except (binascii.Error, UnicodeDecodeError) as exc:
        raise ConfigError(f"{what}: invalid base64") from exc


def js_json_stringify(value) -> str:
    """Byte-identical to JavaScript JSON.stringify for lists of plain strings."""
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def fingerprint(cfg: list, fields: str) -> str:
    return _sha_utf8(js_json_stringify([[p[k] for k in fields] for p in cfg]))


def validate_export(cfg, cfg_manifest: dict, firmware: str) -> dict:
    """Validate a raw export (the ``data.cfg`` array). Returns a summary."""
    checked = cfg_manifest["checked_fields"]
    expected_keys = sorted(checked + "c")
    if not isinstance(cfg, list) or len(cfg) != cfg_manifest["profiles"]:
        raise ConfigError(f"Expected {cfg_manifest['profiles']} configuration profiles.")
    checks_done = 0
    for i, prof in enumerate(cfg, 1):
        if not isinstance(prof, dict):
            raise ConfigError(f"Profile {i}: not an object.")
        if sorted(prof) != expected_keys:
            raise ConfigError(f"Profile {i}: unexpected field set.")
        if not all(isinstance(prof[k], str) for k in expected_keys):
            raise ConfigError(f"Profile {i}: non-string field.")
        if prof["p"] != cfg_manifest["device_type_string"]:
            raise ConfigError(f"Profile {i}: unexpected device type.")
        if _b64text(prof["v"], f"Profile {i} version") != firmware:
            raise ConfigError(f"Profile {i}: export is not from firmware V{firmware} (stale export?).")
        try:
            sums = json.loads(_b64text(prof["c"], f"Profile {i} checksum block"))
        except json.JSONDecodeError as exc:
            raise ConfigError(f"Profile {i}: checksum block is not JSON.") from exc
        if not isinstance(sums, dict) or sorted(sums) != sorted(checked):
            raise ConfigError(f"Profile {i}: unexpected checksum keys.")
        for k in checked:
            if _sha_utf8(prof[k]) != sums[k]:
                raise ConfigError(f"Profile {i}: checksum failed for field '{k}' ({FIELD_NAMES.get(k, '?')}).")
            checks_done += 1
    return {
        "profiles": len(cfg),
        "integrity_checks": checks_done,
        "fingerprint": fingerprint(cfg, cfg_manifest["fingerprint_fields"]),
    }


def diff_exports(a: list, b: list, fields: str) -> list[tuple[int, str]]:
    """List (profile number, field letter) pairs that differ. No contents."""
    out = []
    for i, (pa, pb) in enumerate(zip(a, b), 1):
        for k in fields:
            if pa.get(k) != pb.get(k):
                out.append((i, k))
    if len(a) != len(b):
        out.append((0, "#profiles"))
    return out


def load_backup_text(text: str):
    """Accept a NuPhyIO export (bare array) or this tool's backup (same format)."""
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise ConfigError("Backup is not valid JSON.") from exc
    if isinstance(data, dict) and isinstance(data.get("data"), dict) and "cfg" in data["data"]:
        data = data["data"]["cfg"]
    return data
