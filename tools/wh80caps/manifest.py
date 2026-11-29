"""Load and strictly validate firmware patch manifests (``patches/*.json``).

A manifest describes exactly one official stock image. Nothing in this project
works on an image whose size and SHA-256 are not pinned by a manifest.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from .riscv import ARG_REGS, simulate_slot

ROOT = Path(__file__).resolve().parents[2]
PATCH_DIR = ROOT / "patches"
RESEARCH_DIR = PATCH_DIR / "research"

HEX64 = re.compile(r"^[0-9a-f]{64}$")
HEXSTR = re.compile(r"^(?:[0-9a-f]{2})+$")
RGB = re.compile(r"^#[0-9A-F]{6}$")


class ManifestError(ValueError):
    pass


def _req(cond: bool, msg: str) -> None:
    if not cond:
        raise ManifestError(msg)


def parse_rgb(text: str) -> tuple[int, int, int]:
    _req(isinstance(text, str) and bool(RGB.match(text)), f"bad RGB literal {text!r} (want #RRGGBB, upper case)")
    return tuple(int(text[i:i + 2], 16) for i in (1, 3, 5))  # type: ignore[return-value]


def validate(m: dict, *, source: str = "manifest") -> dict:
    """Validate structure and internal consistency. Returns *m* unchanged."""
    p = f"{source}: "
    _req(isinstance(m, dict), p + "not an object")
    _req(m.get("schema_version") == 2, p + "schema_version must be 2")
    for key in ("id", "device", "firmware", "component", "status"):
        _req(isinstance(m.get(key), str) and m[key], p + f"missing string '{key}'")
    _req(re.fullmatch(r"\d+", m["firmware"]) is not None, p + "firmware must be digits, e.g. '123'")
    _req(isinstance(m.get("flash_enabled"), bool), p + "flash_enabled must be boolean")

    stock = m.get("stock")
    _req(isinstance(stock, dict), p + "missing stock")
    _req(isinstance(stock.get("sha256"), str) and HEX64.match(stock["sha256"]), p + "stock.sha256 must be 64 lower-case hex")
    _req(isinstance(stock.get("size_bytes"), int) and stock["size_bytes"] > 0, p + "stock.size_bytes must be positive int")
    _req(isinstance(stock.get("archive_member"), str) and stock["archive_member"].endswith(".bin"), p + "stock.archive_member must be a .bin name")

    slot = m.get("slot")
    _req(isinstance(slot, dict), p + "missing slot")
    off, length = slot.get("file_offset"), slot.get("length_bytes")
    _req(isinstance(off, int) and isinstance(length, int), p + "slot offset/length must be ints")
    _req(0 <= off and length > 0 and off + length <= stock["size_bytes"], p + "slot outside image bounds")
    _req(length % 2 == 0, p + "slot length must be even (RISC-V instruction alignment)")
    _req(isinstance(slot.get("analysis_base"), int) and slot.get("virtual_address") == slot["analysis_base"] + off,
         p + "slot.virtual_address must equal analysis_base + file_offset")
    _req(isinstance(slot.get("before_hex"), str) and HEXSTR.match(slot["before_hex"]), p + "slot.before_hex must be hex")
    before = bytes.fromhex(slot["before_hex"])
    _req(len(before) == length, p + "slot.before_hex length != length_bytes")
    regs = slot.get("registers")
    _req(regs == {"red": "a0", "green": "a1", "blue": "a2"},
         p + "slot.registers must be the RISC-V argument order red=a0 green=a1 blue=a2")
    original = parse_rgb(slot.get("original_rgb"))
    try:
        sim = simulate_slot(before)
    except ValueError as exc:
        raise ManifestError(p + f"slot.before_hex is not a plain colour load: {exc}") from exc
    _req(tuple(sim[r] for r in ARG_REGS) == original, p + "slot.before_hex does not load original_rgb")

    presets = m.get("presets")
    _req(isinstance(presets, list), p + "presets must be a list")
    names = set()
    for i, pr in enumerate(presets):
        q = p + f"presets[{i}]: "
        _req(isinstance(pr, dict), q + "not an object")
        _req(isinstance(pr.get("name"), str) and re.fullmatch(r"[a-z0-9-]+", pr["name"]) is not None, q + "bad name")
        _req(pr["name"] not in names, q + "duplicate name")
        names.add(pr["name"])
        rgb = parse_rgb(pr.get("rgb"))
        _req(isinstance(pr.get("after_hex"), str) and HEXSTR.match(pr["after_hex"]), q + "after_hex must be hex")
        after = bytes.fromhex(pr["after_hex"])
        _req(len(after) == length, q + "after_hex length != slot length")
        try:
            sim = simulate_slot(after)
        except ValueError as exc:
            raise ManifestError(q + f"after_hex rejected: {exc}") from exc
        _req(tuple(sim[r] for r in ARG_REGS) == rgb, q + "after_hex does not load rgb")
        _req(pr.get("changed_bytes") == sum(a != b for a, b in zip(before, after)), q + "changed_bytes mismatch")
        _req(isinstance(pr.get("patched_sha256"), str) and HEX64.match(pr["patched_sha256"]), q + "patched_sha256 must be hex")
        _req(isinstance(pr.get("hardware_tested"), bool), q + "hardware_tested must be boolean")

    usb = m.get("usb")
    _req(isinstance(usb, dict), p + "missing usb")
    for k in ("application_vid", "application_pid", "bootloader_vid", "bootloader_pid"):
        _req(isinstance(usb.get(k), str) and re.fullmatch(r"[0-9a-f]{4}", usb[k]) is not None, p + f"usb.{k} must be 4 hex digits")
    _req(isinstance(usb.get("device_type"), int), p + "usb.device_type must be int")

    if m["flash_enabled"]:
        _req(any(pr["hardware_tested"] for pr in presets), p + "flash_enabled requires at least one hardware-tested preset")
        _req(isinstance(stock.get("archive_url"), str) and stock["archive_url"].startswith("https://"), p + "flash_enabled requires stock.archive_url")
        cfg = m.get("config")
        _req(isinstance(cfg, dict), p + "flash_enabled requires config")
        _req(isinstance(cfg.get("profiles"), int) and cfg["profiles"] > 0, p + "config.profiles must be positive int")
        _req(cfg.get("device_type_string") == str(usb["device_type"]), p + "config.device_type_string must match usb.device_type")
        chk, fp = cfg.get("checked_fields"), cfg.get("fingerprint_fields")
        _req(isinstance(chk, str) and isinstance(fp, str), p + "config field lists must be strings")
        _req(chk == "".join(sorted(chk)) and len(set(chk)) == len(chk) and "c" not in chk, p + "config.checked_fields must be sorted unique, without 'c'")
        _req(set(fp) <= set(chk) and {"p", "v"} <= set(chk) - set(fp), p + "fingerprint_fields must be checked_fields minus p and v")
        upd = m.get("updater")
        _req(isinstance(upd, dict), p + "flash_enabled requires updater pins")
        _req(upd.get("origin") == "https://drive.nuphy.io", p + "updater.origin must be the official NuPhyIO origin")
        _req(isinstance(upd.get("bundle"), str) and upd["bundle"].startswith("/static/js/"), p + "updater.bundle bad")
        _req(isinstance(upd.get("bundle_sha256"), str) and HEX64.match(upd["bundle_sha256"]), p + "updater.bundle_sha256 bad")
        for k in ("updater_module", "metadata_module"):
            _req(isinstance(upd.get(k), int), p + f"updater.{k} must be int")
        for k in ("webpack_chunk_global", "updater_export", "device_enum_export", "metadata_export"):
            _req(isinstance(upd.get(k), str) and upd[k], p + f"updater.{k} must be string")
        _req(upd.get("normalized_e2prom") is False, p + "updater.normalized_e2prom must be false (no EEPROM erase)")
    return m


def load(path: Path) -> dict:
    return validate(json.loads(Path(path).read_text(encoding="utf-8")), source=Path(path).name)


def load_all(*, research: bool = False) -> list[dict]:
    paths = sorted(PATCH_DIR.glob("*.json"))
    if research:
        paths += sorted(RESEARCH_DIR.glob("*.json"))
    manifests = [load(p) for p in paths]
    for p, m in zip(paths, manifests):
        if p.parent == RESEARCH_DIR:
            _req(not m["flash_enabled"], f"{p.name}: research manifests must have flash_enabled=false")
        else:
            _req(m["flash_enabled"], f"{p.name}: manifests in patches/ must be flash_enabled; put others in patches/research/")
    ids = [m["id"] for m in manifests]
    _req(len(ids) == len(set(ids)), "duplicate manifest ids")
    hashes = [m["stock"]["sha256"] for m in manifests]
    _req(len(hashes) == len(set(hashes)), "two manifests claim the same stock image")
    return manifests


def find_by_stock(sha256: str, *, research: bool = False) -> dict | None:
    for m in load_all(research=research):
        if m["stock"]["sha256"] == sha256:
            return m
    return None
