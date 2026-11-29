"""Command-line interface. Offline only, except the explicit ``download`` command.

Nothing here talks to a keyboard. Writing a candidate image to disk requires
``--output`` and never overwrites an existing file.
"""
from __future__ import annotations

import argparse
import json
import sys
import urllib.request
from pathlib import Path

from . import __version__
from .colour import nearest_representable, parse_colour, plan_slot, representable, to_hex
from .config import FIELD_NAMES, diff_exports, load_backup_text, validate_export
from .manifest import ManifestError, find_by_stock, load_all
from .patcher import PatchError, apply_colour, extract_stock, sha256, verify_stock
from .riscv import decode, decode_one

COMMANDS = {"patch", "colour", "color", "inspect", "download", "check-backup", "compare-backups", "manifests"}


def _manifest_for_firmware(fw: str, research: bool) -> dict:
    for m in load_all(research=research):
        if m["firmware"] == fw:
            return m
    raise ManifestError(f"No {'research ' if research else ''}manifest for firmware V{fw}.")


def _stock_from_path(path: Path, research: bool) -> tuple[bytes, dict]:
    blob = path.read_bytes()
    for m in load_all(research=research):
        try:
            stock = extract_stock(blob, m)
        except PatchError:
            continue
        found = find_by_stock(sha256(stock), research=research)
        if found:
            return stock, found
    hint = "" if research else " (research-only versions need --research)"
    raise PatchError(f"{path.name} is not a known official stock image{hint}. SHA-256: {sha256(blob)}")


def _resolve_colour(args, manifest) -> tuple[int, int, int]:
    if args.preset:
        for pr in manifest["presets"]:
            if pr["name"] == args.preset:
                return parse_colour(pr["rgb"])
        raise PatchError(f"No preset {args.preset!r}. Available: {', '.join(p['name'] for p in manifest['presets'])}")
    rgb = parse_colour(args.colour or "red")
    if not representable(rgb):
        near = nearest_representable(rgb)
        if not args.nearest:
            raise PatchError(f"{to_hex(rgb)} does not fit the instruction slot. Nearest that fits: {to_hex(near)}. "
                             "Re-run with that colour, or add --nearest.")
        print(f"Note: {to_hex(rgb)} does not fit; using nearest {to_hex(near)}.")
        rgb = near
    return rgb


def cmd_patch(args) -> int:
    stock, manifest = _stock_from_path(args.stock, args.research)
    rgb = _resolve_colour(args, manifest)
    res = apply_colour(stock, manifest, rgb)
    print(f"Verified {manifest['device']} V{manifest['firmware']} stock image ({manifest['id']}).")
    print(f"Manifest status : {manifest['status']}")
    print(f"Colour          : {res.rgb}" + (f" (preset '{res.preset}')" if res.preset else ""))
    print(f"Hardware tested : {'YES (pinned preset)' if res.hardware_tested else 'NO - generated candidate, never tried on hardware'}")
    print(f"Stock SHA-256   : {res.stock_sha256}")
    print(f"Candidate SHA256: {res.candidate_sha256}")
    print(f"Slot @ {manifest['slot']['file_offset']:#x}: {res.slot_before.hex(' ')} -> {res.slot_after.hex(' ')}")
    for line in res.asm:
        print(f"    {line}")
    print(f"Bytes changed   : {res.changed_bytes}")
    if args.output:
        with args.output.open("xb") as out:  # exclusive create: never overwrite
            out.write(res.candidate)
        print(f"Wrote local candidate: {args.output}")
        print("This file is for inspection. Do not redistribute it; it is derived from NuPhy's firmware.")
    else:
        print("Dry run: no file written and no hardware accessed.")
    return 0


def cmd_colour(args) -> int:
    manifest = _manifest_for_firmware(args.firmware, args.research)
    rgb = parse_colour(args.colour)
    before = bytes.fromhex(manifest["slot"]["before_hex"])
    print(f"Requested: {to_hex(rgb)}  (V{manifest['firmware']}, slot {len(before)} bytes)")
    plan = plan_slot(rgb, before)
    if plan is None:
        near = nearest_representable(rgb)
        print(f"Does NOT fit. Nearest colour that fits: {to_hex(near)}")
        plan = plan_slot(near, before)
    for line in plan.asm:
        print(f"    {line}")
    print(f"Slot bytes: {plan.code.hex(' ')}  ({plan.changed_bytes} bytes differ from stock)")
    tested = any(parse_colour(p["rgb"]) == plan.rgb and p["hardware_tested"] for p in manifest["presets"])
    print("Hardware tested: " + ("YES" if tested else "NO (generated; not yet reported working on hardware)"))
    return 0


def cmd_inspect(args) -> int:
    stock, manifest = _stock_from_path(args.stock, True)
    verify_stock(stock, manifest)
    slot = manifest["slot"]
    base, off, n = slot["analysis_base"], slot["file_offset"], slot["length_bytes"]
    lo = max(0, off - args.context)
    print(f"{manifest['id']}: disassembly {base + lo:#x}..{base + off + n + args.context:#x} (base {base:#x})")
    for insn in decode(stock, lo, min(len(stock), off + n + args.context), base):
        mark = ">>" if off <= insn.offset < off + n else "  "
        print(f"{mark} {insn.offset + base:#07x}  {insn.raw.hex():8}  {insn.text()}")
    hits = set()
    for o in range(0, len(stock) - 4, 2):
        try:
            i = decode_one(stock, o, base)
        except ValueError:
            continue
        if i.target is not None and base + off < i.target < base + off + n:
            hits.add(f"{o + base:#x}: {i.text()}")
    print(f"Pattern occurrences: {stock.count(bytes.fromhex(slot['before_hex']))}")
    print("Direct branches into slot interior (all-alignment sweep): " + (", ".join(sorted(hits)) or "none"))
    return 0


def cmd_download(args) -> int:
    manifest = _manifest_for_firmware(args.firmware, False)
    url = manifest["stock"]["archive_url"]
    args.dest.mkdir(parents=True, exist_ok=True)
    zpath = args.dest / url.rsplit("/", 1)[-1]
    bpath = args.dest / manifest["stock"]["archive_member"]
    print(f"Downloading official archive: {url}")
    req = urllib.request.Request(url, headers={"User-Agent": f"wh80-caps-colour/{__version__}"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        blob = resp.read(16 * 1024 * 1024)
    stock = extract_stock(blob, manifest)
    verify_stock(stock, manifest)
    for path, data in ((zpath, blob), (bpath, stock)):
        if path.exists():
            if path.read_bytes() != data:
                raise PatchError(f"{path} exists with different contents; not overwriting.")
            continue
        with path.open("xb") as fh:
            fh.write(data)
    print(f"Verified SHA-256 {sha256(stock)} ({len(stock)} bytes)")
    print(f"Saved: {bpath}")
    return 0


def _load_backup(path: Path, manifest: dict):
    cfg = load_backup_text(path.read_text(encoding="utf-8"))
    return cfg, validate_export(cfg, manifest["config"], manifest["firmware"])


def cmd_check_backup(args) -> int:
    manifest = _manifest_for_firmware(args.firmware, False)
    _, summary = _load_backup(args.backup, manifest)
    print(f"Valid WH80 V{manifest['firmware']} export: {summary['profiles']} profiles, "
          f"{summary['integrity_checks']} field checksums OK.")
    print(f"Fingerprint: {summary['fingerprint']}")
    return 0


def cmd_compare(args) -> int:
    manifest = _manifest_for_firmware(args.firmware, False)
    a, sa = _load_backup(args.before, manifest)
    b, sb = _load_backup(args.after, manifest)
    diffs = diff_exports(a, b, manifest["config"]["checked_fields"])
    if not diffs:
        print("Identical: every exported field matches in every profile.")
        return 0
    print("Differences (contents are not shown):")
    for prof, field in diffs:
        print(f"  profile {prof}: '{field}' ({FIELD_NAMES.get(field, '?')})")
    return 3


def cmd_manifests(args) -> int:
    for m in load_all(research=True):
        tested = [p["name"] for p in m["presets"] if p["hardware_tested"]]
        print(f"{m['id']:12} V{m['firmware']:4} flash_enabled={str(m['flash_enabled']).lower():5} "
              f"hw-tested presets: {', '.join(tested) or 'none'}\n    {m['status']}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="patch_firmware.py", description="Offline NuPhy WH80 Caps Lock colour patcher. "
                                 "Never touches a keyboard.")
    ap.add_argument("--version", action="version", version=__version__)
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("patch", help="verify stock and build a candidate (dry run unless --output)")
    p.add_argument("stock", type=Path, help="official .bin or NuPhy's .zip")
    g = p.add_mutually_exclusive_group()
    g.add_argument("--colour", "--color", dest="colour", help="#RRGGBB, r,g,b or name (default: red)")
    g.add_argument("--preset", help="named preset from the manifest, e.g. red")
    p.add_argument("--nearest", action="store_true", help="if the colour does not fit, use the nearest that does")
    p.add_argument("--output", type=Path, help="write candidate to a NEW file")
    p.add_argument("--research", action="store_true", help="allow research-only (non-flashable) manifests")
    p.set_defaults(fn=cmd_patch)

    for name in ("colour", "color"):
        c = sub.add_parser(name, help="show how a colour would be encoded (no firmware needed)")
        c.add_argument("colour")
        c.add_argument("--firmware", default="123")
        c.add_argument("--research", action="store_true")
        c.set_defaults(fn=cmd_colour)

    i = sub.add_parser("inspect", help="disassemble the slot and check for branches into it")
    i.add_argument("stock", type=Path)
    i.add_argument("--context", type=int, default=48)
    i.set_defaults(fn=cmd_inspect)

    d = sub.add_parser("download", help="download and verify the official stock image from NuPhy")
    d.add_argument("--firmware", default="123")
    d.add_argument("--dest", type=Path, default=Path("firmware"))
    d.set_defaults(fn=cmd_download)

    b = sub.add_parser("check-backup", help="validate a NuPhyIO configuration export")
    b.add_argument("backup", type=Path)
    b.add_argument("--firmware", default="123")
    b.set_defaults(fn=cmd_check_backup)

    cb = sub.add_parser("compare-backups", help="list which profile fields differ between two exports")
    cb.add_argument("before", type=Path)
    cb.add_argument("after", type=Path)
    cb.add_argument("--firmware", default="123")
    cb.set_defaults(fn=cmd_compare)

    sub.add_parser("manifests", help="list supported firmware manifests").set_defaults(fn=cmd_manifests)
    return ap


def main(argv: list[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    # Backwards compatible: `patch_firmware.py STOCK.bin [--output X]` == `patch STOCK.bin ...`
    if argv and argv[0] not in COMMANDS and not argv[0].startswith("-"):
        argv.insert(0, "patch")
    ap = build_parser()
    args = ap.parse_args(argv)
    try:
        return args.fn(args)
    except (OSError, ValueError, KeyError, json.JSONDecodeError) as exc:
        print(f"Refused: {exc}", file=sys.stderr)
        return 1
