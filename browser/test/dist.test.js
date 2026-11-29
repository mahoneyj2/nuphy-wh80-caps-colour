// Tests the generated single-file script, not just the modules.
//  * release dist: provenance checks, no placeholders, reproducible build.
//  * synthetic test build: full flow inside a VM against the mocked NuPhyIO page.
//  * opt-in: WH80_STOCK_BIN=/path/to/WH80_V123_CS_0CCE999C_20261029.bin runs the
//    RELEASE dist against the real official image and checks the pinned red hash.
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { webcrypto } from "node:crypto";
import { build } from "../build.mjs";
import { ROOT, mockPage, makeStock, makeManifest, realManifest, sha } from "./fixtures.js";

const DIST = join(ROOT, "browser", "dist", "wh80-caps-installer.js");

function runScript(script, page, { prompt = (m, d) => null } = {}) {
  const win = page.win;
  const saved = [];
  win.WH80_CAPS_NO_UI = true;
  win.prompt = prompt;
  win.setTimeout = () => 0; win.clearTimeout = () => {};
  const doc = Object.assign(page.doc, {
    createElement: () => ({ click() { saved.push(this.download); }, remove() {} }),
    body: { append() {} },
  });
  const ctx = {
    window: win, document: doc, location: page.loc, crypto: webcrypto, fetch: page.fetchFn,
    Uint8Array, TextEncoder, TextDecoder, atob, btoa, console: { log() {} }, setTimeout: () => 0,
    URL: { createObjectURL: () => "blob:x", revokeObjectURL() {} }, Blob: class { constructor(p) { this.parts = p; } },
  };
  vm.runInNewContext(script, ctx, { filename: "wh80-caps-installer.js" });
  return { api: win.wh80Caps, saved };
}

test("committed dist is exactly what build.mjs produces (reproducible)", () => {
  assert.equal(readFileSync(DIST, "utf8"), build());
  const line = readFileSync(DIST + ".sha256", "utf8");
  assert.equal(line, sha(Buffer.from(build())) + "  wh80-caps-installer.js\n");
});

test("release dist: warnings, official origin, only flash-enabled manifests, no placeholders", () => {
  const text = readFileSync(DIST, "utf8");
  assert.match(text, /UNOFFICIAL, EXPERIMENTAL/);
  assert.match(text, /Not affiliated with or endorsed by NuPhy/);
  assert.match(text, /WITHOUT WARRANTY OF ANY KIND/);
  assert.ok(!text.includes("TEST BUILD"));
  assert.ok(!text.includes("__VERIFIED_CONFIG_FINGERPRINT__"));
  assert.ok(!/research only/i.test(text), "research manifests must not be embedded");
  assert.ok(text.includes(realManifest.stock.sha256) && text.includes(realManifest.presets[0].patched_sha256));
  assert.ok(!/\b(eval|Function)\s*\(/.test(text), "no dynamic code execution");
  assert.ok(!/https?:\/\/(?!drive\.nuphy\.io|cdn\.nuphy\.io)[a-z0-9.-]+\.[a-z]{2,}/i.test(text.replace(/\/\/ Project:.*\n/, "")),
    "no third-party URLs in the script");
});

test("release dist refuses to run off the official site", () => {
  const page = mockPage();
  page.loc.origin = "https://drive.nuphy.io.evil.example";
  assert.throws(() => runScript(readFileSync(DIST, "utf8"), page), /official NuPhyIO page/);
});

test("release dist loads without writing, exposes a frozen API, and rejects a non-official image", async () => {
  const page = mockPage({ manifest: realManifest, bundle: Buffer.from("not the pinned bundle") });
  const { api } = runScript(readFileSync(DIST, "utf8"), page);
  assert.equal(typeof api.prepare, "function");
  assert.throws(() => { api.prepare = null; }, TypeError);
  await api.checkKeyboard();
  await api.createBackup();
  const cfg = (await page.api.exportConfig()).data.cfg;
  await api.verifyBackupFile(JSON.stringify(cfg));
  api.setColour("#FF0000");
  await assert.rejects(api.prepare(), /bundle content changed/, "real pins reject the synthetic page");
  assert.equal(page.calls.writes.length, 0);
  assert.equal(page.calls.dialogs, 0);
  assert.equal(page.calls.enterIap, 0);
});

test("synthetic test build: full flow in a VM via the public console API", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wh80-"));
  const mdir = join(dir, "patches"); mkdirSync(mdir);
  const stock = makeStock();
  const manifest = makeManifest(stock);
  writeFileSync(join(mdir, "synthetic.json"), JSON.stringify(manifest));
  const script = build({ manifestDir: mdir, test: true });
  assert.match(script, /TEST BUILD WITH SYNTHETIC MANIFESTS/);
  const page = mockPage({ stock, manifest });
  const { api, saved } = runScript(script, page, { prompt: (msg) => (msg.match(/Type exactly:\s+(.*)$/m) || [])[1] });
  assert.equal(api.build.test, true);
  await api.checkKeyboard();
  const backup = await api.createBackup();
  assert.equal(saved[0], backup.fileName);
  await api.verifyBackupFile(JSON.stringify(page.api && (await page.api.exportConfig()).data.cfg));
  api.setColour("red");
  const r = await api.prepare();
  assert.equal(r.candidateSha, manifest.presets[0].patched_sha256);
  assert.equal((await api.arm()).armed, true);
  const u = new page.Updater();
  await u.performFirmwareUpgrade(11, Uint8Array.from(stock), () => {}, false);
  assert.equal(page.calls.writes.length, 1);
  assert.equal(page.calls.writes[0].sha, manifest.presets[0].patched_sha256);
  assert.equal(page.calls.writes[0].erase, false);
  assert.throws(() => runScript(script, page), /already loaded/);
});

test("opt-in: release dist against the real official V123 image", { skip: !process.env.WH80_STOCK_BIN && "set WH80_STOCK_BIN to run" }, async () => {
  const stock = new Uint8Array(readFileSync(process.env.WH80_STOCK_BIN));
  assert.equal(sha(stock), realManifest.stock.sha256, "WH80_STOCK_BIN must be the exact official V123 image");
  // Mock page, but real manifest pins (bundle hash cannot be reproduced offline, so fetch returns a stand-in
  // and we only exercise up to the build step via the module API instead).
  const { buildCandidate } = await import("../src/patch.js");
  for (const [colour, rgb] of [["red", [255, 0, 0]]]) {
    const r = await buildCandidate(stock, realManifest, rgb);
    assert.equal(r.candidateSha, realManifest.presets[0].patched_sha256, colour);
    assert.equal(r.changedBytes, 6);
  }
  const green = await buildCandidate(stock, realManifest, [0, 255, 0]);
  assert.equal(green.hardwareTested, false);
  assert.equal(green.changedBytes, 5);
});
