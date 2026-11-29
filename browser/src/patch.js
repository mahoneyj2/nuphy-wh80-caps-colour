// Build a candidate image from the official stock bytes. Mirrors tools/wh80caps/patcher.py.
import { check, fail, hexToBytes, sha256Hex } from "./util.js";
import { planSlot, toHexColour } from "./colour.js";
import { simulateSlot } from "./riscv.js";
import { rgbFromHex } from "./manifest.js";

export async function verifyStock(stock, manifest) {
  check(stock instanceof Uint8Array, "stock firmware must be bytes");
  check(stock.length === manifest.stock.size_bytes, "stock firmware size mismatch");
  check((await sha256Hex(stock)) === manifest.stock.sha256, "stock firmware hash mismatch");
  const before = hexToBytes(manifest.slot.before_hex);
  const off = manifest.slot.file_offset;
  check(before.every((v, i) => stock[off + i] === v), "expected Caps Lock instruction bytes missing");
}

export function findPreset(manifest, rgb) {
  return manifest.presets.find((p) => rgbFromHex(p.rgb).every((v, i) => v === rgb[i])) || null;
}

export async function buildCandidate(stock, manifest, rgb) {
  await verifyStock(stock, manifest);
  const { file_offset: off, length_bytes: len } = manifest.slot;
  const before = hexToBytes(manifest.slot.before_hex);
  const plan = planSlot(rgb, before);
  if (!plan) fail(toHexColour(rgb) + " cannot be encoded in the " + len + "-byte slot");
  const preset = findPreset(manifest, rgb);
  if (preset) {
    const pinned = hexToBytes(preset.after_hex);
    check(pinned.every((v, i) => v === plan.code[i]), "planner output differs from pinned preset bytes; refusing");
  }
  check(simulateSlot(plan.code).every((v, i) => v === rgb[i]), "independent slot check failed");
  const candidate = Uint8Array.from(stock);
  candidate.set(plan.code, off);
  let changed = 0;
  for (let i = 0; i < stock.length; i++) {
    if (stock[i] !== candidate[i]) {
      check(i >= off && i < off + len, "a byte outside the colour slot changed");
      changed++;
    }
  }
  check(changed === plan.changedBytes, "unexpected changed-byte count");
  const candidateSha = await sha256Hex(candidate);
  if (preset) check(changed === preset.changed_bytes && candidateSha === preset.patched_sha256, "patched hash mismatch against pinned preset");
  return {
    rgb: toHexColour(rgb), candidate, candidateSha, stockSha: manifest.stock.sha256, changedBytes: changed,
    slotAfter: plan.code, asm: plan.asm, preset: preset ? preset.name : null, hardwareTested: !!(preset && preset.hardware_tested),
  };
}
