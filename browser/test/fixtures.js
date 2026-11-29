// Synthetic fixtures: a fake "stock" image, matching manifest, synthetic
// configuration exports and a mocked NuPhyIO page. No vendor code or data.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const realManifest = JSON.parse(readFileSync(join(ROOT, "patches", "wh80-v123.json"), "utf8"));
export const vectors = JSON.parse(readFileSync(join(ROOT, "tests", "vectors", "colour_slots.json"), "utf8"));
export const configVectors = JSON.parse(readFileSync(join(ROOT, "tests", "vectors", "config_fingerprint.json"), "utf8"));

export const sha = (b) => createHash("sha256").update(b).digest("hex");
export const hex = (b) => Buffer.from(b).toString("hex");
export const b64 = (s) => Buffer.from(s, "utf8").toString("base64");

export const SLOT_OFFSET = 0x400;
export const BEFORE = Buffer.from(realManifest.slot.before_hex, "hex");
export const RED_AFTER = Buffer.from(realManifest.presets[0].after_hex, "hex");

export function makeStock(size = 4096) {
  const out = new Uint8Array(size);
  let x = 0x12345678;
  for (let i = 0; i < size; i++) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; out[i] = x >>> 24; }
  out.set(BEFORE, SLOT_OFFSET);
  return out;
}

export const BUNDLE = Buffer.from("/* synthetic NuPhyIO bundle for tests */");

export function makeManifest(stock = makeStock()) {
  const m = structuredClone(realManifest);
  m.id = "synthetic-v123";
  m.status = "SYNTHETIC TEST MANIFEST";
  m.stock.sha256 = sha(stock);
  m.stock.size_bytes = stock.length;
  m.stock.archive_url = "https://cdn.example.invalid/synthetic.zip";
  m.slot.file_offset = SLOT_OFFSET;
  m.slot.virtual_address = m.slot.analysis_base + SLOT_OFFSET;
  const red = Uint8Array.from(stock); red.set(RED_AFTER, SLOT_OFFSET);
  m.presets[0].patched_sha256 = sha(red);
  m.updater.bundle_sha256 = sha(BUNDLE);
  return m;
}

const PROFILE_ORDER = "cfkrdmtnhpva".split("");

export function makeProfile(i, overrides = {}, { version = "123", type = "11" } = {}) {
  const p = {};
  for (const k of "adfhkmnrt") p[k] = b64("synthetic-profile-" + i + "-field-" + k);
  p.p = type; p.v = b64(version);
  Object.assign(p, overrides);
  const sums = Object.fromEntries("adfhkmnprtv".split("").map((k) => [k, sha(Buffer.from(p[k], "utf8"))]));
  p.c = b64(JSON.stringify(sums));
  return Object.fromEntries(PROFILE_ORDER.map((k) => [k, p[k]]));
}

export function makeConfig(n = 3, opts) {
  return Array.from({ length: n }, (_, i) => makeProfile(i, {}, opts));
}

// Mocked NuPhyIO page. Tracks every native call so tests can assert that no
// write / bootloader entry happens outside the armed path.
export function mockPage({
  stock = makeStock(), manifest = makeManifest(stock), config = makeConfig(), firmware = "123",
  device = { deviceType: 11, vendorId: 0x19f5, productId: 0xa011, productName: "WH80" },
  bundleSrc = "/static/js/main.b3fb29e0.js", bundle = BUNDLE, meta = {}, corruptDownload = false,
  contexts = 1, loadFirmwareThrows = false,
} = {}) {
  const calls = { writes: [], dialogs: 0, enterIap: 0, exports: 0, downloads: 0 };
  let cfg = config;
  const api = {
    getDeviceInfo: async () => device,
    getFirmwareInfo: async () => ({ success: true, version: firmware }),
    exportConfig: async () => { calls.exports++; return { success: true, data: { cfg: structuredClone(cfg) }, deviceName: "WH80" }; },
    enterIap: () => { calls.enterIap++; throw new Error("enterIap must never be called by this tool"); },
    importConfig: async () => ({ success: true }),
  };
  class Updater {
    constructor() { this.rfFlag = 0; this.upgraderDevice = { vendorId: 0x19f5, productId: 0x8a04 }; }
    async downloadFirmware() { calls.downloads++; const d = Uint8Array.from(stock); if (corruptDownload) d[0] ^= 1; return d; }
    async performFirmwareUpgrade(type, bytes, progress, erase) { calls.writes.push({ type, sha: sha(bytes), erase, bytes }); return { success: true }; }
  }
  const metadata = { versionNumber: "123", sha256: manifest.stock.sha256, firmwareFileUrl: manifest.stock.archive_url, e2Prom: false, ...meta };
  const ctx = {
    loadFirmware: async (type, m, a) => { if (loadFirmwareThrows) throw new Error("dialog failed"); calls.dialogs++; calls.lastLoad = { type, meta: m, api: a }; },
    loadLatestVersionToBootDevice() {}, updateMultipleFirmwaresToLatest() {}, setCurrentUpgrader() {},
  };
  const mods = { 24968: { f6: Updater, ui: { WH80: 11 } }, 39006: { po: async () => metadata } };
  const win = { keyboardApi: api, webpackChunkNuPhyIO: { push([, , cb]) { cb((id) => mods[id]); } } };
  let fiber = { child: null };
  for (let i = 0; i < contexts; i++) fiber = { child: { memoizedProps: { value: i === 0 ? ctx : { ...ctx } } }, sibling: fiber };
  const doc = {
    scripts: [{ src: "https://drive.nuphy.io" + bundleSrc }],
    getElementById: () => ({ "__reactContainer$x": { stateNode: { current: fiber } } }),
  };
  const loc = { origin: "https://drive.nuphy.io" };
  const fetchFn = async () => ({ ok: true, arrayBuffer: async () => Uint8Array.from(bundle).buffer });
  return { win, doc, loc, fetchFn, api, Updater, ctx, calls, manifest, stock, setConfig: (c) => { cfg = c; } };
}
