"""Minimal RV32IC encoder/decoder used to build and *independently* check the
Caps Lock colour instruction slot.

Only a deliberately tiny, well-understood subset is *encoded*:

* ``addi rd, x0, imm``  (32-bit, imm 0..2047 used here)
* ``c.li rd, imm``      (16-bit, imm -32..31; we only emit 0..31)
* ``c.mv rd, rs2``      (16-bit register copy)
* ``c.nop``             (16-bit padding)

The decoder understands enough of RV32I + RVC to disassemble the region around
the patch site for review. Vendor-specific (WCH XW) compressed opcodes are
reported as ``<unknown>`` rather than guessed.
"""
from __future__ import annotations

from dataclasses import dataclass

REG_NAMES = [
    "zero", "ra", "sp", "gp", "tp", "t0", "t1", "t2",
    "s0", "s1", "a0", "a1", "a2", "a3", "a4", "a5",
    "a6", "a7", "s2", "s3", "s4", "s5", "s6", "s7",
    "s8", "s9", "s10", "s11", "t3", "t4", "t5", "t6",
]
REG = {name: i for i, name in enumerate(REG_NAMES)}
# Registers the colour slot may write: the RGB argument registers only.
ARG_REGS = ("a0", "a1", "a2")


def _sext(value: int, bits: int) -> int:
    sign = 1 << (bits - 1)
    return (value & (sign - 1)) - (value & sign)


# ---------------------------------------------------------------- encoders

def enc_addi(rd: str, rs1: str, imm: int) -> bytes:
    if not -2048 <= imm <= 2047:
        raise ValueError(f"addi immediate out of range: {imm}")
    word = ((imm & 0xFFF) << 20) | (REG[rs1] << 15) | (0 << 12) | (REG[rd] << 7) | 0x13
    return word.to_bytes(4, "little")


def enc_c_li(rd: str, imm: int) -> bytes:
    if REG[rd] == 0:
        raise ValueError("c.li rd must not be x0")
    if not -32 <= imm <= 31:
        raise ValueError(f"c.li immediate out of range: {imm}")
    imm6 = imm & 0x3F
    half = (0b010 << 13) | (((imm6 >> 5) & 1) << 12) | (REG[rd] << 7) | ((imm6 & 0x1F) << 2) | 0b01
    return half.to_bytes(2, "little")


def enc_c_mv(rd: str, rs2: str) -> bytes:
    if REG[rd] == 0 or REG[rs2] == 0:
        raise ValueError("c.mv registers must not be x0")
    half = (0b100 << 13) | (0 << 12) | (REG[rd] << 7) | (REG[rs2] << 2) | 0b10
    return half.to_bytes(2, "little")


def enc_c_nop() -> bytes:
    return (0x0001).to_bytes(2, "little")


# ---------------------------------------------------------------- decoder

@dataclass(frozen=True)
class Insn:
    offset: int
    size: int
    raw: bytes
    mnemonic: str
    operands: tuple = ()
    rd: int | None = None
    rs1: int | None = None
    rs2: int | None = None
    imm: int | None = None
    target: int | None = None  # absolute (analysis) address for branches/jumps

    def text(self) -> str:
        ops = ", ".join(str(o) for o in self.operands)
        return f"{self.mnemonic} {ops}".strip()


def _decode32(word: int, off: int, addr: int) -> Insn:
    raw = word.to_bytes(4, "little")
    opc = word & 0x7F
    rd = (word >> 7) & 0x1F
    f3 = (word >> 12) & 7
    rs1 = (word >> 15) & 0x1F
    rs2 = (word >> 20) & 0x1F
    f7 = word >> 25
    r = REG_NAMES
    mk = lambda m, ops=(), **kw: Insn(off, 4, raw, m, tuple(ops), **kw)  # noqa: E731
    if opc == 0x13:
        imm = _sext(word >> 20, 12)
        names = {0: "addi", 2: "slti", 3: "sltiu", 4: "xori", 6: "ori", 7: "andi"}
        if f3 in names:
            return mk(names[f3], (r[rd], r[rs1], imm), rd=rd, rs1=rs1, imm=imm)
        if f3 == 1:
            return mk("slli", (r[rd], r[rs1], rs2), rd=rd, rs1=rs1, imm=rs2)
        if f3 == 5:
            return mk("srai" if f7 & 0x20 else "srli", (r[rd], r[rs1], rs2), rd=rd, rs1=rs1, imm=rs2)
    if opc == 0x33:
        table = {(0, 0): "add", (0, 0x20): "sub", (1, 0): "sll", (2, 0): "slt", (3, 0): "sltu",
                 (4, 0): "xor", (5, 0): "srl", (5, 0x20): "sra", (6, 0): "or", (7, 0): "and",
                 (0, 1): "mul", (1, 1): "mulh", (2, 1): "mulhsu", (3, 1): "mulhu",
                 (4, 1): "div", (5, 1): "divu", (6, 1): "rem", (7, 1): "remu"}
        if (f3, f7) in table:
            return mk(table[(f3, f7)], (r[rd], r[rs1], r[rs2]), rd=rd, rs1=rs1, rs2=rs2)
    if opc == 0x37:
        return mk("lui", (r[rd], hex(word >> 12)), rd=rd, imm=word & 0xFFFFF000)
    if opc == 0x17:
        return mk("auipc", (r[rd], hex(word >> 12)), rd=rd, imm=word & 0xFFFFF000)
    if opc == 0x03:
        imm = _sext(word >> 20, 12)
        names = {0: "lb", 1: "lh", 2: "lw", 4: "lbu", 5: "lhu"}
        if f3 in names:
            return mk(names[f3], (r[rd], f"{imm}({r[rs1]})"), rd=rd, rs1=rs1, imm=imm)
    if opc == 0x23:
        imm = _sext(((word >> 25) << 5) | ((word >> 7) & 0x1F), 12)
        names = {0: "sb", 1: "sh", 2: "sw"}
        if f3 in names:
            return mk(names[f3], (r[rs2], f"{imm}({r[rs1]})"), rs1=rs1, rs2=rs2, imm=imm)
    if opc == 0x63:
        imm = _sext((((word >> 31) & 1) << 12) | (((word >> 7) & 1) << 11)
                    | (((word >> 25) & 0x3F) << 5) | (((word >> 8) & 0xF) << 1), 13)
        names = {0: "beq", 1: "bne", 4: "blt", 5: "bge", 6: "bltu", 7: "bgeu"}
        if f3 in names:
            return mk(names[f3], (r[rs1], r[rs2], hex(addr + imm)), rs1=rs1, rs2=rs2, imm=imm, target=addr + imm)
    if opc == 0x6F:
        imm = _sext((((word >> 31) & 1) << 20) | (((word >> 12) & 0xFF) << 12)
                    | (((word >> 20) & 1) << 11) | (((word >> 21) & 0x3FF) << 1), 21)
        return mk("jal", (r[rd], hex(addr + imm)), rd=rd, imm=imm, target=addr + imm)
    if opc == 0x67 and f3 == 0:
        imm = _sext(word >> 20, 12)
        return mk("jalr", (r[rd], f"{imm}({r[rs1]})"), rd=rd, rs1=rs1, imm=imm)
    return Insn(off, 4, raw, "<unknown32>")


def _decode16(half: int, off: int, addr: int) -> Insn:
    raw = half.to_bytes(2, "little")
    op = half & 3
    f3 = half >> 13
    r = REG_NAMES
    rp = lambda v: 8 + (v & 7)  # noqa: E731  compressed register x8..x15
    mk = lambda m, ops=(), **kw: Insn(off, 2, raw, m, tuple(ops), **kw)  # noqa: E731
    rd = (half >> 7) & 0x1F
    rs2 = (half >> 2) & 0x1F
    imm6 = _sext((((half >> 12) & 1) << 5) | ((half >> 2) & 0x1F), 6)
    if half == 0x0001:
        return mk("c.nop")
    if op == 0:
        if f3 == 0 and half != 0:
            nz = (((half >> 7) & 0xF) << 6) | (((half >> 11) & 3) << 4) | (((half >> 5) & 1) << 3) | (((half >> 6) & 1) << 2)
            d = rp(half >> 2)
            return mk("c.addi4spn", (r[d], "sp", nz), rd=d, imm=nz)
        if f3 in (2, 6):
            uimm = (((half >> 10) & 7) << 3) | (((half >> 6) & 1) << 2) | (((half >> 5) & 1) << 6)
            a, b = rp(half >> 7), rp(half >> 2)
            if f3 == 2:
                return mk("c.lw", (r[b], f"{uimm}({r[a]})"), rd=b, rs1=a, imm=uimm)
            return mk("c.sw", (r[b], f"{uimm}({r[a]})"), rs1=a, rs2=b, imm=uimm)
    if op == 1:
        if f3 == 0:
            return mk("c.addi", (r[rd], imm6), rd=rd, rs1=rd, imm=imm6)
        if f3 in (1, 5):
            imm = _sext((((half >> 12) & 1) << 11) | (((half >> 8) & 1) << 10) | (((half >> 9) & 3) << 8)
                        | (((half >> 6) & 1) << 7) | (((half >> 7) & 1) << 6) | (((half >> 2) & 1) << 5)
                        | (((half >> 11) & 1) << 4) | (((half >> 3) & 7) << 1), 12)
            name = "c.jal" if f3 == 1 else "c.j"
            return mk(name, (hex(addr + imm),), rd=1 if f3 == 1 else 0, imm=imm, target=addr + imm)
        if f3 == 2:
            return mk("c.li", (r[rd], imm6), rd=rd, imm=imm6)
        if f3 == 3:
            if rd == 2:
                nz = _sext((((half >> 12) & 1) << 9) | (((half >> 3) & 3) << 7) | (((half >> 5) & 1) << 6)
                           | (((half >> 2) & 1) << 5) | (((half >> 6) & 1) << 4), 10)
                return mk("c.addi16sp", ("sp", nz), rd=2, imm=nz)
            return mk("c.lui", (r[rd], hex((imm6 << 12) & 0xFFFFFFFF)), rd=rd, imm=imm6 << 12)
        if f3 == 4:
            sub = (half >> 10) & 3
            d = rp(half >> 7)
            if sub in (0, 1):
                sh = (((half >> 12) & 1) << 5) | ((half >> 2) & 0x1F)
                return mk("c.srli" if sub == 0 else "c.srai", (r[d], sh), rd=d, rs1=d, imm=sh)
            if sub == 2:
                return mk("c.andi", (r[d], imm6), rd=d, rs1=d, imm=imm6)
            if not (half >> 12) & 1:
                s = rp(half >> 2)
                name = ["c.sub", "c.xor", "c.or", "c.and"][(half >> 5) & 3]
                return mk(name, (r[d], r[s]), rd=d, rs1=d, rs2=s)
        if f3 in (6, 7):
            imm = _sext((((half >> 12) & 1) << 8) | (((half >> 5) & 3) << 6) | (((half >> 2) & 1) << 5)
                        | (((half >> 10) & 3) << 3) | (((half >> 3) & 3) << 1), 9)
            s = rp(half >> 7)
            name = "c.beqz" if f3 == 6 else "c.bnez"
            return mk(name, (r[s], hex(addr + imm)), rs1=s, imm=imm, target=addr + imm)
    if op == 2:
        if f3 == 0:
            sh = (((half >> 12) & 1) << 5) | ((half >> 2) & 0x1F)
            return mk("c.slli", (r[rd], sh), rd=rd, rs1=rd, imm=sh)
        if f3 == 2:
            uimm = (((half >> 12) & 1) << 5) | (((half >> 4) & 7) << 2) | (((half >> 2) & 3) << 6)
            return mk("c.lwsp", (r[rd], f"{uimm}(sp)"), rd=rd, rs1=2, imm=uimm)
        if f3 == 4:
            bit12 = (half >> 12) & 1
            if not bit12 and rs2 == 0 and rd:
                return mk("c.jr", (r[rd],), rs1=rd)
            if not bit12 and rs2:
                return mk("c.mv", (r[rd], r[rs2]), rd=rd, rs2=rs2)
            if bit12 and rs2 == 0 and rd == 0:
                return mk("c.ebreak")
            if bit12 and rs2 == 0:
                return mk("c.jalr", (r[rd],), rd=1, rs1=rd)
            if bit12:
                return mk("c.add", (r[rd], r[rs2]), rd=rd, rs1=rd, rs2=rs2)
        if f3 == 6:
            uimm = (((half >> 9) & 0xF) << 2) | (((half >> 7) & 3) << 6)
            return mk("c.swsp", (r[rs2], f"{uimm}(sp)"), rs1=2, rs2=rs2, imm=uimm)
    return Insn(off, 2, raw, "<unknown16>")


def decode_one(data: bytes, off: int, base: int = 0) -> Insn:
    if off + 2 > len(data):
        raise ValueError("truncated instruction")
    half = int.from_bytes(data[off:off + 2], "little")
    if half & 3 != 3:
        return _decode16(half, off, base + off)
    if off + 4 > len(data):
        raise ValueError("truncated instruction")
    return _decode32(int.from_bytes(data[off:off + 4], "little"), off, base + off)


def decode(data: bytes, start: int = 0, end: int | None = None, base: int = 0) -> list[Insn]:
    end = len(data) if end is None else end
    out, off = [], start
    while off < end:
        insn = decode_one(data, off, base)
        out.append(insn)
        off += insn.size
    return out


# ------------------------------------------------------------- simulation

ALLOWED_SLOT_OPS = {"addi", "c.li", "c.mv", "c.nop"}


def simulate_slot(code: bytes) -> dict[str, int]:
    """Decode *code* and evaluate it, accepting only the tiny allowed subset.

    Returns the final values of a0/a1/a2. Raises ValueError if any instruction
    is outside the subset, writes a non-argument register, reads an argument
    register before it is written, or if the code does not decode to exactly
    ``len(code)`` bytes. This is the independent check applied to every
    generated colour slot, in Python and (mirrored) in the browser helper.
    """
    regs: dict[str, int] = {}
    total = 0
    for insn in decode(code):
        total += insn.size
        if insn.mnemonic not in ALLOWED_SLOT_OPS:
            raise ValueError(f"disallowed instruction in colour slot: {insn.text()}")
        if insn.mnemonic == "c.nop":
            continue
        name = REG_NAMES[insn.rd]
        if name not in ARG_REGS:
            raise ValueError(f"colour slot writes non-argument register {name}")
        if insn.mnemonic == "addi":
            if insn.rs1 != 0:
                raise ValueError("addi in colour slot must use x0 as source")
            regs[name] = insn.imm
        elif insn.mnemonic == "c.li":
            regs[name] = insn.imm
        elif insn.mnemonic == "c.mv":
            src = REG_NAMES[insn.rs2]
            if src not in regs:
                raise ValueError(f"c.mv reads {src} before the slot sets it")
            regs[name] = regs[src]
    if total != len(code):
        raise ValueError("colour slot does not decode to its exact length")
    missing = [r for r in ARG_REGS if r not in regs]
    if missing:
        raise ValueError(f"colour slot leaves {', '.join(missing)} unset")
    return regs
