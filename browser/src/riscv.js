// Tiny RV32IC subset for the Caps Lock colour slot.
// Mirrors tools/wh80caps/riscv.py (encoders + slot simulator). Shared test
// vectors in tests/vectors/colour_slots.json keep the two in lock-step.
import { fail, check } from "./util.js";

export const REGS = { zero: 0, a0: 10, a1: 11, a2: 12 };
const REG_NAME = { 10: "a0", 11: "a1", 12: "a2" };
export const ARG_REGS = ["a0", "a1", "a2"];

function le32(word) {
  return [word & 0xff, (word >>> 8) & 0xff, (word >>> 16) & 0xff, (word >>> 24) & 0xff];
}

function le16(half) {
  return [half & 0xff, (half >>> 8) & 0xff];
}

export function encAddiZero(rd, imm) {
  check(Number.isInteger(imm) && imm >= 0 && imm <= 2047, "addi immediate out of range");
  return le32(((imm & 0xfff) << 20) | (0 << 15) | (0 << 12) | (REGS[rd] << 7) | 0x13);
}

export function encCLi(rd, imm) {
  check(Number.isInteger(imm) && imm >= -32 && imm <= 31, "c.li immediate out of range");
  const i6 = imm & 0x3f;
  return le16((0b010 << 13) | (((i6 >> 5) & 1) << 12) | (REGS[rd] << 7) | ((i6 & 0x1f) << 2) | 0b01);
}

export function encCMv(rd, rs2) {
  return le16((0b100 << 13) | (REGS[rd] << 7) | (REGS[rs2] << 2) | 0b10);
}

export function encCNop() {
  return [0x01, 0x00];
}

function sext(v, bits) {
  const sign = 1 << (bits - 1);
  return (v & (sign - 1)) - (v & sign);
}

// Decode + evaluate a colour slot, accepting ONLY addi rd,x0,imm / c.li / c.mv
// / c.nop that write a0..a2. Independent of the planner that produced it.
export function simulateSlot(code) {
  const regs = {};
  let off = 0;
  while (off < code.length) {
    check(off + 2 <= code.length, "truncated slot");
    const half = code[off] | (code[off + 1] << 8);
    if ((half & 3) === 3) {
      check(off + 4 <= code.length, "truncated slot");
      const word = (half | (code[off + 2] << 16) | (code[off + 3] << 24)) >>> 0;
      const opc = word & 0x7f, rd = (word >>> 7) & 0x1f, f3 = (word >>> 12) & 7, rs1 = (word >>> 15) & 0x1f;
      check(opc === 0x13 && f3 === 0, "disallowed 32-bit instruction in colour slot");
      check(rs1 === 0, "addi in colour slot must use x0 as source");
      check(REG_NAME[rd], "colour slot writes a non-argument register");
      regs[REG_NAME[rd]] = sext(word >>> 20, 12);
      off += 4;
      continue;
    }
    if (half === 0x0001) {
      off += 2;
      continue;
    }
    const op = half & 3, f3 = half >>> 13, rd = (half >>> 7) & 0x1f;
    if (op === 1 && f3 === 2) {
      check(REG_NAME[rd], "colour slot writes a non-argument register");
      regs[REG_NAME[rd]] = sext((((half >>> 12) & 1) << 5) | ((half >>> 2) & 0x1f), 6);
    } else if (op === 2 && f3 === 4 && !((half >>> 12) & 1) && ((half >>> 2) & 0x1f) !== 0) {
      const rs2 = (half >>> 2) & 0x1f;
      check(REG_NAME[rd], "colour slot writes a non-argument register");
      check(REG_NAME[rs2] && REG_NAME[rs2] in regs, "c.mv reads a register before the slot sets it");
      regs[REG_NAME[rd]] = regs[REG_NAME[rs2]];
    } else {
      fail("disallowed 16-bit instruction in colour slot");
    }
    off += 2;
  }
  for (const r of ARG_REGS) check(r in regs, "colour slot leaves " + r + " unset");
  return [regs.a0, regs.a1, regs.a2];
}
