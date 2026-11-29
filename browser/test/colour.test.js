import { test } from "node:test";
import assert from "node:assert/strict";
import { parseColour, planSlot, representable, nearestRepresentable, toHexColour } from "../src/colour.js";
import { simulateSlot, encAddiZero, encCLi, encCMv } from "../src/riscv.js";
import { vectors, hex } from "./fixtures.js";

const before = Buffer.from(vectors.before_hex, "hex");

test("JS planner matches every shared Python vector byte-for-byte", () => {
  for (const v of vectors.vectors) {
    const rgb = parseColour(v.colour);
    const plan = planSlot(rgb, before);
    assert.equal(plan !== null, v.fits, v.colour);
    if (plan) assert.equal(hex(plan.code), v.slot_hex, v.colour);
    const near = nearestRepresentable(rgb);
    assert.equal(toHexColour(near), v.nearest, v.colour);
    const np = planSlot(near, before);
    assert.equal(hex(np.code), v.nearest_slot_hex, v.colour);
    assert.equal(np.changedBytes, v.nearest_changed_bytes, v.colour);
  }
});

test("red reproduces the hardware-tested bytes; stock colour reproduces stock", () => {
  assert.equal(hex(planSlot([255, 0, 0], before).code), "130600001305f00f8145");
  assert.equal(planSlot([255, 0, 0], before).changedBytes, 6);
  const stock = planSlot([15, 232, 251], before);
  assert.equal(hex(stock.code), vectors.before_hex);
  assert.equal(stock.changedBytes, 0);
});

test("every representable colour round-trips through the independent simulator (sampled)", () => {
  for (let r = 0; r < 256; r += 17) for (let g = 0; g < 256; g += 15) for (let b = 0; b < 256; b += 13) {
    const rgb = [r, g, b];
    const plan = planSlot(rgb, before);
    assert.equal(plan !== null, representable(rgb), String(rgb));
    if (plan) { assert.deepEqual(simulateSlot(plan.code), rgb); assert.equal(plan.code.length, 10); }
  }
});

test("boundary: c.li is only used for 0..31", () => {
  assert.equal(representable([255, 128, 31]), true);
  assert.equal(representable([255, 128, 32]), false);
  assert.equal(representable([200, 200, 100]), true);
});

test("colour parsing", () => {
  assert.deepEqual(parseColour("#ff0000"), [255, 0, 0]);
  assert.deepEqual(parseColour("00FF00"), [0, 255, 0]);
  assert.deepEqual(parseColour("#00f"), [0, 0, 255]);
  assert.deepEqual(parseColour("255, 128, 0"), [255, 128, 0]);
  assert.deepEqual(parseColour("rgb(1,2,3)"), [1, 2, 3]);
  assert.deepEqual(parseColour("Red"), [255, 0, 0]);
  for (const bad of ["", "#12345", "256,0,0", "blurple", "#gg0000", "constructor"]) assert.throws(() => parseColour(bad), /colour/);
});

test("planSlot rejects bad RGB input", () => {
  for (const bad of [[256, 0, 0], [-1, 0, 0], [1.5, 0, 0], [0, 0], "red"]) assert.throws(() => planSlot(bad, before));
});

test("simulator rejects anything outside the tiny allowed subset", () => {
  const ok = [...encAddiZero("a0", 1), ...encAddiZero("a1", 2), ...encCLi("a2", 3)];
  assert.deepEqual(simulateSlot(Uint8Array.from(ok)), [1, 2, 3]);
  const cases = {
    "writes s0": [0x13, 0x04, 0x10, 0x00, ...encAddiZero("a1", 2), ...encCLi("a2", 3)],
    "addi from non-zero source": [0x13, 0x85, 0x15, 0x00, ...encAddiZero("a1", 2), ...encCLi("a2", 3)],
    "branch": [0x63, 0x00, 0x00, 0x00, ...encAddiZero("a1", 2), ...encCLi("a2", 3)],
    "jal": [0xef, 0x00, 0x00, 0x00, ...encAddiZero("a1", 2), ...encCLi("a2", 3)],
    "leaves a2 unset": [...encAddiZero("a0", 1), ...encAddiZero("a1", 2), 0x01, 0x00],
    "mv before set": [...encCMv("a0", "a2"), ...encAddiZero("a1", 2), ...encAddiZero("a2", 3)],
    "truncated": [...encAddiZero("a0", 1), ...encAddiZero("a1", 2), 0x13],
  };
  for (const [name, code] of Object.entries(cases)) assert.throws(() => simulateSlot(Uint8Array.from(code)), undefined, name);
});

test("original V123 slot decodes to stock cyan", () => {
  assert.deepEqual(simulateSlot(before), [15, 232, 251]);
});
