"""Apply a colour to a hash-pinned stock image. Pure functions, no I/O."""
from __future__ import annotations

import hashlib
import io
import zipfile
from dataclasses import dataclass

from .colour import SlotPlan, plan_slot, to_hex
from .manifest import parse_rgb
from .riscv import ARG_REGS, simulate_slot


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class PatchError(ValueError):
    pass


@dataclass(frozen=True)
class PatchResult:
    manifest_id: str
    firmware: str
    rgb: str
    candidate: bytes
    stock_sha256: str
    candidate_sha256: str
    changed_bytes: int
    slot_before: bytes
    slot_after: bytes
    asm: tuple[str, ...]
    preset: str | None
    hardware_tested: bool


def extract_stock(blob: bytes, manifest: dict) -> bytes:
    """Return the stock .bin from either the raw image or NuPhy's ZIP archive."""
    if blob[:4] == b"PK\x03\x04":
        member = manifest["stock"]["archive_member"]
        with zipfile.ZipFile(io.BytesIO(blob)) as z:
            names = z.namelist()
            if member not in names:
                raise PatchError(f"Archive does not contain {member} (has: {', '.join(names)})")
            return z.read(member)
    return blob


def verify_stock(stock: bytes, manifest: dict) -> None:
    image, slot = manifest["stock"], manifest["slot"]
    if len(stock) != image["size_bytes"]:
        raise PatchError(f"Unrecognised stock firmware: size {len(stock)} != {image['size_bytes']}.")
    if sha256(stock) != image["sha256"]:
        raise PatchError("Unrecognised stock firmware: SHA-256 mismatch. Use the exact official image.")
    before = bytes.fromhex(slot["before_hex"])
    off = slot["file_offset"]
    if stock[off:off + len(before)] != before:
        raise PatchError("Expected Caps Lock instruction bytes do not match.")
    if stock.count(before) != 1:
        raise PatchError("Caps Lock instruction pattern is not unique in this image.")


def find_preset(manifest: dict, rgb: tuple[int, int, int]) -> dict | None:
    for pr in manifest["presets"]:
        if parse_rgb(pr["rgb"]) == tuple(rgb):
            return pr
    return None


def apply_colour(stock: bytes, manifest: dict, rgb: tuple[int, int, int]) -> PatchResult:
    """Build a candidate image that loads *rgb* in the Caps Lock slot.

    Fails closed on any unexpected input. Only bytes inside the slot may differ.
    If *rgb* is a pinned preset, the result must equal the preset bytes and hash.
    """
    verify_stock(stock, manifest)
    slot = manifest["slot"]
    before = bytes.fromhex(slot["before_hex"])
    off, length = slot["file_offset"], slot["length_bytes"]

    plan: SlotPlan | None = plan_slot(tuple(rgb), before)
    if plan is None:
        raise PatchError(f"{to_hex(rgb)} cannot be encoded in the {length}-byte slot; use the nearest suggested colour.")
    preset = find_preset(manifest, rgb)
    if preset is not None and bytes.fromhex(preset["after_hex"]) != plan.code:
        raise PatchError("Planner output differs from the pinned preset bytes; refusing (code drift?).")

    after = plan.code
    sim = simulate_slot(after)
    if tuple(sim[r] for r in ARG_REGS) != tuple(rgb):
        raise PatchError("Independent slot check failed.")
    candidate = stock[:off] + after + stock[off + length:]
    if len(candidate) != len(stock):
        raise PatchError("Size changed.")
    diffs = [i for i, (a, b) in enumerate(zip(stock, candidate)) if a != b]
    if any(not off <= i < off + length for i in diffs):
        raise PatchError("A byte outside the colour slot changed.")
    if len(diffs) != plan.changed_bytes:
        raise PatchError("Unexpected changed-byte count.")
    cand_sha = sha256(candidate)
    if preset is not None:
        if len(diffs) != preset["changed_bytes"] or cand_sha != preset["patched_sha256"]:
            raise PatchError("Patched SHA-256 mismatch against pinned preset.")
    return PatchResult(
        manifest_id=manifest["id"], firmware=manifest["firmware"], rgb=to_hex(rgb), candidate=candidate,
        stock_sha256=manifest["stock"]["sha256"], candidate_sha256=cand_sha, changed_bytes=len(diffs),
        slot_before=before, slot_after=after, asm=plan.asm,
        preset=preset["name"] if preset else None,
        hardware_tested=bool(preset and preset["hardware_tested"]),
    )
