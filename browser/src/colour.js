// Colour parsing and slot planning. Mirrors tools/wh80caps/colour.py.
import { check, countDiff } from "./util.js";
import { ARG_REGS, encAddiZero, encCLi, encCMv, encCNop, simulateSlot } from "./riscv.js";

export const C_LI_MAX = 31;
const STOCK_ORDER = ["a2", "a1", "a0"];

export const NAMED_COLOURS = {
  red: [255, 0, 0], green: [0, 255, 0], blue: [0, 0, 255], white: [255, 255, 255],
  yellow: [255, 255, 0], magenta: [255, 0, 255], cyan: [0, 255, 255], orange: [255, 128, 0],
  purple: [128, 0, 255], pink: [255, 0, 128], amber: [255, 191, 0], lime: [128, 255, 0],
  off: [0, 0, 0], stock: [15, 232, 251],
};

export function parseColour(text) {
  check(typeof text === "string", "colour must be a string");
  const s = text.trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(NAMED_COLOURS, s)) return NAMED_COLOURS[s].slice();
  let m = /^#?([0-9a-f]{6})$/.exec(s);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = /^#?([0-9a-f]{3})$/.exec(s);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16));
  m = /^(?:rgb\()?\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)?$/.exec(s);
  if (m) {
    const v = m.slice(1).map(Number);
    if (v.every((x) => x <= 255)) return v;
  }
  throw new Error("WH80: unrecognised colour " + JSON.stringify(text) + "; use #RRGGBB or r,g,b");
}

export function toHexColour(rgb) {
  return "#" + rgb.map((v) => v.toString(16).padStart(2, "0").toUpperCase()).join("");
}

function permutations(xs) {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
}

function inversions(order) {
  const pos = Object.fromEntries(STOCK_ORDER.map((r, i) => [r, i]));
  let n = 0;
  for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) if (pos[order[i]] > pos[order[j]]) n++;
  return n;
}

function compareBytes(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}

// Returns {rgb, code: Uint8Array, asm: string[], changedBytes} or null when it cannot fit.
export function planSlot(rgb, before) {
  check(Array.isArray(rgb) && rgb.length === 3 && rgb.every((v) => Number.isInteger(v) && v >= 0 && v <= 255),
    "RGB channels must be integers 0..255");
  const want = { a0: rgb[0], a1: rgb[1], a2: rgb[2] };
  let best = null;
  for (const order of permutations(ARG_REGS)) {
    const choices = order.map((reg, i) => {
      const opts = [["addi"]];
      if (want[reg] <= C_LI_MAX) opts.push(["li"]);
      for (const src of order.slice(0, i)) if (want[src] === want[reg]) opts.push(["mv", src]);
      return opts;
    });
    const combos = choices.reduce((acc, opts) => acc.flatMap((c) => opts.map((o) => [...c, o])), [[]]);
    for (const combo of combos) {
      let code = [];
      const asm = [];
      order.forEach((reg, i) => {
        const op = combo[i];
        if (op[0] === "addi") { code = code.concat(encAddiZero(reg, want[reg])); asm.push(`addi ${reg}, zero, ${want[reg]}`); }
        else if (op[0] === "li") { code = code.concat(encCLi(reg, want[reg])); asm.push(`c.li ${reg}, ${want[reg]}`); }
        else { code = code.concat(encCMv(reg, op[1])); asm.push(`c.mv ${reg}, ${op[1]}`); }
      });
      if (code.length > before.length) continue;
      while (code.length < before.length) { code = code.concat(encCNop()); asm.push("c.nop"); }
      const key = [countDiff(code, before), inversions(order)];
      if (!best || key[0] < best.key[0] || (key[0] === best.key[0] && (key[1] < best.key[1] ||
          (key[1] === best.key[1] && compareBytes(code, best.code) < 0)))) {
        best = { key, code, asm };
      }
    }
  }
  if (!best) return null;
  const code = Uint8Array.from(best.code);
  const sim = simulateSlot(code);
  check(sim.every((v, i) => v === rgb[i]), "encoder/decoder disagreement; refusing");
  return { rgb: rgb.slice(), code, asm: best.asm, changedBytes: best.key[0] };
}

export function representable(rgb) {
  const [r, g, b] = rgb;
  return Math.min(r, g, b) <= C_LI_MAX || r === g || g === b || r === b;
}

export function nearestRepresentable(rgb) {
  if (representable(rgb)) return rgb.slice();
  const options = [];
  for (let i = 0; i < 3; i++) {
    let alt = rgb.slice(); alt[i] = Math.min(rgb[i], C_LI_MAX); options.push(alt);
    for (let j = 0; j < 3; j++) if (i !== j) { alt = rgb.slice(); alt[i] = rgb[j]; options.push(alt); }
  }
  for (const [i, j] of [[0, 1], [1, 2], [0, 2]]) {
    const alt = rgb.slice(); const avg = Math.floor((rgb[i] + rgb[j] + 1) / 2); alt[i] = alt[j] = avg; options.push(alt);
  }
  const dist = (c) => c.reduce((s, v, k) => s + (v - rgb[k]) ** 2, 0);
  options.sort((x, y) => dist(x) - dist(y) || compareBytes(x, y));
  return options[0];
}
