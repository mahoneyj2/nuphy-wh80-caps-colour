import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCandidate } from "../src/patch.js";
import { checkManifest, selectManifest } from "../src/manifest.js";
import { makeStock, makeManifest, realManifest, sha, SLOT_OFFSET } from "./fixtures.js";

test("exact red patch on synthetic stock: 6 bytes, only inside slot, pinned hash", async () => {
  const stock = makeStock(), m = makeManifest(stock);
  const r = await buildCandidate(stock, m, [255, 0, 0]);
  assert.equal(r.changedBytes, 6);
  assert.equal(r.candidateSha, m.presets[0].patched_sha256);
  assert.equal(r.hardwareTested, true);
  assert.equal(r.preset, "red");
  for (let i = 0; i < stock.length; i++) if (i < SLOT_OFFSET || i >= SLOT_OFFSET + 10) assert.equal(r.candidate[i], stock[i]);
  assert.equal(sha(stock), m.stock.sha256, "input not mutated");
});

test("generated colour is flagged untested", async () => {
  const stock = makeStock(), m = makeManifest(stock);
  const r = await buildCandidate(stock, m, [0, 255, 0]);
  assert.equal(r.hardwareTested, false);
  assert.equal(r.preset, null);
  assert.equal(r.changedBytes, 5);
});

test("refuses wrong / corrupt / truncated stock", async () => {
  const stock = makeStock(), m = makeManifest(stock);
  const flipped = Uint8Array.from(stock); flipped[0] ^= 1;
  await assert.rejects(buildCandidate(flipped, m, [255, 0, 0]), /hash mismatch/);
  await assert.rejects(buildCandidate(stock.slice(0, -1), m, [255, 0, 0]), /size mismatch/);
  await assert.rejects(buildCandidate(Array.from(stock), m, [255, 0, 0]), /must be bytes/);
});

test("refuses when expected instruction bytes are missing", async () => {
  const stock = makeStock(), m = makeManifest(stock);
  m.slot.file_offset = SLOT_OFFSET + 2; // hash still matches; pattern check must catch it
  await assert.rejects(buildCandidate(stock, m, [255, 0, 0]), /instruction bytes missing/);
});

test("refuses if pinned preset bytes and planner disagree", async () => {
  const stock = makeStock(), m = makeManifest(stock);
  m.presets[0].after_hex = "1305f00f930500000146"; // valid red, but not the pinned encoding
  await assert.rejects(buildCandidate(stock, m, [255, 0, 0]), /differs from pinned preset/);
});

test("refuses if pinned output hash mismatches", async () => {
  const stock = makeStock(), m = makeManifest(stock);
  m.presets[0].patched_sha256 = "0".repeat(64);
  await assert.rejects(buildCandidate(stock, m, [255, 0, 0]), /patched hash mismatch/);
});

test("refuses colours that do not fit", async () => {
  const stock = makeStock(), m = makeManifest(stock);
  await assert.rejects(buildCandidate(stock, m, [255, 105, 180]), /cannot be encoded/);
});

test("real manifest passes runtime checks; bad manifests fail closed", () => {
  checkManifest(structuredClone(realManifest));
  const bad = [
    (m) => { m.flash_enabled = false; },
    (m) => { m.updater.origin = "https://evil.example"; },
    (m) => { m.updater.normalized_e2prom = true; },
    (m) => { m.slot.file_offset = m.stock.size_bytes; },
    (m) => { m.slot.original_rgb = "#000000"; },
    (m) => { m.presets[0].rgb = "#00FF00"; },
    (m) => { m.presets[0].hardware_tested = false; },
    (m) => { m.stock.sha256 = "xyz"; },
  ];
  for (const mut of bad) { const m = structuredClone(realManifest); mut(m); assert.throws(() => checkManifest(m), undefined, mut.toString()); }
});

test("selectManifest is exact", () => {
  assert.equal(selectManifest([realManifest], "123"), realManifest);
  assert.equal(selectManifest([realManifest], 123), realManifest);
  assert.throws(() => selectManifest([realManifest], "124"), /not supported/);
  assert.throws(() => selectManifest([realManifest], "12"), /not supported/);
});
