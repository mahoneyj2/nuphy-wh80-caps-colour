"""Shared synthetic fixtures for the Python tests. No vendor data."""
from __future__ import annotations

import copy
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

from wh80caps import manifest as manifest_mod  # noqa: E402
from wh80caps.patcher import sha256  # noqa: E402

REAL = manifest_mod.load(ROOT / "patches" / "wh80-v123.json")
VECTORS = json.loads((ROOT / "tests" / "vectors" / "colour_slots.json").read_text())
CONFIG_VECTORS = json.loads((ROOT / "tests" / "vectors" / "config_fingerprint.json").read_text())
BEFORE = bytes.fromhex(REAL["slot"]["before_hex"])
RED_AFTER = bytes.fromhex(REAL["presets"][0]["after_hex"])
SLOT_OFFSET = 0x400


def make_stock(size: int = 4096) -> bytes:
    """Same generator as browser/test/fixtures.js."""
    out = bytearray(size)
    x = 0x12345678
    for i in range(size):
        x = (x * 1103515245 + 12345) & 0xFFFFFFFF
        out[i] = x >> 24
    out[SLOT_OFFSET:SLOT_OFFSET + len(BEFORE)] = BEFORE
    return bytes(out)


def make_manifest(stock: bytes | None = None) -> dict:
    stock = make_stock() if stock is None else stock
    m = copy.deepcopy(REAL)
    m["id"] = "synthetic-v123"
    m["stock"]["sha256"] = sha256(stock)
    m["stock"]["size_bytes"] = len(stock)
    m["slot"]["file_offset"] = SLOT_OFFSET
    m["slot"]["virtual_address"] = m["slot"]["analysis_base"] + SLOT_OFFSET
    red = stock[:SLOT_OFFSET] + RED_AFTER + stock[SLOT_OFFSET + 10:]
    m["presets"][0]["patched_sha256"] = sha256(red)
    return manifest_mod.validate(m, source="synthetic")
