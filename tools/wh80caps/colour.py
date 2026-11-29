"""Colour parsing and instruction-slot planning.

The stock slot is 10 bytes. Without moving or overwriting any following
instruction, it can hold:

* ``addi rd, x0, v``  4 bytes, any v in 0..255
* ``c.li rd, v``      2 bytes, v in 0..31 (we never rely on sign extension)
* ``c.mv rd, rs``     2 bytes, copies a channel already set in the slot
* ``c.nop``           2 bytes, padding

So a colour fits exactly when at least one channel is 0..31, or two channels are
equal. Otherwise we can suggest the nearest colour that fits. Among all exact
encodings we choose the one that changes the fewest bytes from stock; for
#FF0000 this reproduces the hardware-tested red bytes exactly.
"""
from __future__ import annotations

import itertools
import re
from dataclasses import dataclass

from .riscv import ARG_REGS, enc_addi, enc_c_li, enc_c_mv, enc_c_nop, simulate_slot

CHANNEL_REG = {"red": "a0", "green": "a1", "blue": "a2"}
C_LI_MAX = 31

NAMED = {
    "red": (255, 0, 0), "green": (0, 255, 0), "blue": (0, 0, 255),
    "white": (255, 255, 255), "yellow": (255, 255, 0), "magenta": (255, 0, 255),
    "cyan": (0, 255, 255), "orange": (255, 128, 0), "purple": (128, 0, 255),
    "pink": (255, 0, 128), "amber": (255, 191, 0), "lime": (128, 255, 0),
    "off": (0, 0, 0), "stock": (15, 232, 251),
}


def parse_colour(text: str) -> tuple[int, int, int]:
    """Accept '#RRGGBB', 'RRGGBB', '#RGB', 'r,g,b' (0-255) or a known name."""
    s = text.strip().lower()
    if s in NAMED:
        return NAMED[s]
    m = re.fullmatch(r"#?([0-9a-f]{6})", s)
    if m:
        h = m.group(1)
        return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    m = re.fullmatch(r"#?([0-9a-f]{3})", s)
    if m:
        return tuple(int(c * 2, 16) for c in m.group(1))  # type: ignore[return-value]
    m = re.fullmatch(r"(?:rgb\()?\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)?", s)
    if m:
        vals = tuple(int(v) for v in m.groups())
        if all(0 <= v <= 255 for v in vals):
            return vals  # type: ignore[return-value]
    raise ValueError(f"Unrecognised colour {text!r}. Use #RRGGBB, r,g,b or one of: {', '.join(sorted(NAMED))}")


def to_hex(rgb: tuple[int, int, int]) -> str:
    return "#" + "".join(f"{v:02X}" for v in rgb)


@dataclass(frozen=True)
class SlotPlan:
    rgb: tuple[int, int, int]
    code: bytes
    asm: tuple[str, ...]
    changed_bytes: int


STOCK_ORDER = ("a2", "a1", "a0")  # order the stock slot loads registers in


def _inversions(order) -> int:
    """Pairs of registers loaded in the opposite order to stock (Kendall tau)."""
    pos = {r: i for i, r in enumerate(STOCK_ORDER)}
    return sum(1 for i in range(len(order)) for j in range(i + 1, len(order)) if pos[order[i]] > pos[order[j]])


def _candidates(rgb, length):
    want = dict(zip(ARG_REGS, rgb))
    for order in itertools.permutations(ARG_REGS):
        # each register: 'addi', 'li', or 'mv:<src>'
        choices = []
        for i, reg in enumerate(order):
            opts = [("addi",)]
            if want[reg] <= C_LI_MAX:
                opts.append(("li",))
            for src in order[:i]:
                if want[src] == want[reg]:
                    opts.append(("mv", src))
            choices.append(opts)
        for combo in itertools.product(*choices):
            code, asm = b"", []
            for reg, op in zip(order, combo):
                if op[0] == "addi":
                    code += enc_addi(reg, "zero", want[reg]); asm.append(f"addi {reg}, zero, {want[reg]}")
                elif op[0] == "li":
                    code += enc_c_li(reg, want[reg]); asm.append(f"c.li {reg}, {want[reg]}")
                else:
                    code += enc_c_mv(reg, op[1]); asm.append(f"c.mv {reg}, {op[1]}")
            if len(code) > length:
                continue
            while len(code) < length:
                code += enc_c_nop(); asm.append("c.nop")
            yield code, tuple(asm), _inversions(order)


def plan_slot(rgb: tuple[int, int, int], before: bytes) -> SlotPlan | None:
    """Return the preferred exact encoding of *rgb*, or None if it cannot fit.

    Preference: fewest bytes changed from stock, then register load order
    closest to stock, then lowest byte string (fully deterministic).
    """
    if len(rgb) != 3 or not all(isinstance(v, int) and 0 <= v <= 255 for v in rgb):
        raise ValueError("RGB channels must be integers 0..255")
    best = None
    for code, asm, inv in _candidates(rgb, len(before)):
        changed = sum(a != b for a, b in zip(code, before))
        key = (changed, inv, code)
        if best is None or key < best[0]:
            best = (key, code, asm)
    if best is None:
        return None
    _, code, asm = best
    # Independent check: decode the bytes we just built and evaluate them.
    sim = simulate_slot(code)
    if tuple(sim[r] for r in ARG_REGS) != tuple(rgb):
        raise AssertionError("encoder/decoder disagreement; refusing")
    return SlotPlan(tuple(rgb), code, asm, sum(a != b for a, b in zip(code, before)))


def representable(rgb: tuple[int, int, int]) -> bool:
    r, g, b = rgb
    return min(rgb) <= C_LI_MAX or r == g or g == b or r == b


def nearest_representable(rgb: tuple[int, int, int]) -> tuple[int, int, int]:
    """Closest colour (Euclidean RGB) that fits the 10-byte slot."""
    if representable(rgb):
        return tuple(rgb)  # type: ignore[return-value]
    options = []
    for i in range(3):
        alt = list(rgb); alt[i] = min(rgb[i], C_LI_MAX); options.append(tuple(alt))
        for j in range(3):
            if i != j:
                alt = list(rgb); alt[i] = rgb[j]; options.append(tuple(alt))
    # also try merging two channels to their average
    for i, j in ((0, 1), (1, 2), (0, 2)):
        alt = list(rgb); avg = (rgb[i] + rgb[j] + 1) // 2; alt[i] = alt[j] = avg; options.append(tuple(alt))
    dist = lambda c: sum((a - b) ** 2 for a, b in zip(c, rgb))  # noqa: E731
    return min(options, key=lambda c: (dist(c), c))
