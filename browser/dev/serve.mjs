#!/usr/bin/env node
// UI development harness: serves a MOCK NuPhyIO page on http://localhost:8765 with a
// synthetic firmware image, synthetic settings and a TEST build of the installer.
// Nothing here can talk to a real keyboard (no WebHID is used at all).
//
//   node browser/dev/serve.mjs   then open http://localhost:8765
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "../build.mjs";
import { makeStock, makeManifest, makeConfig, BUNDLE } from "../test/fixtures.js";

const PORT = Number(process.env.PORT || 8765);
const ORIGIN = `http://localhost:${PORT}`;
const stock = makeStock();
const manifest = makeManifest(stock);
manifest.id = "mock-v123";
manifest.status = "MOCK - synthetic dev harness";
manifest.updater.origin = ORIGIN;
const dir = mkdtempSync(join(tmpdir(), "wh80-dev-"));
mkdirSync(join(dir, "p"));
writeFileSync(join(dir, "p", "mock.json"), JSON.stringify(manifest));
const script = build({ manifestDir: join(dir, "p"), test: true });

const page = `<!doctype html><html><head><meta charset="utf-8"><title>MOCK NuPhyIO</title>
<script src="/static/js/main.b3fb29e0.js"></script>
<style>body{font:14px system-ui;background:#f4f4f5;margin:0;padding:24px;color:#111}
.card{background:#fff;border-radius:12px;padding:20px;max-width:560px;box-shadow:0 1px 3px #0002}
code{background:#eee;padding:1px 4px;border-radius:4px}</style></head>
<body><div id="root"><div class="card"><h2>MOCK NuPhyIO (development harness)</h2>
<p>Synthetic WH80 on firmware V123. No real device or firmware is involved.</p>
<p>The installer test build is loaded automatically. Writes are logged below.</p><pre id="out"></pre></div></div>
<script>
const out = (m) => { document.getElementById("out").textContent += m + "\\n"; console.log("[mock] " + m); };
const cfg = ${JSON.stringify(makeConfig())};
const stock = Uint8Array.from(${JSON.stringify(Array.from(stock))});
async function sha(b){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",b)),x=>x.toString(16).padStart(2,"0")).join("")}
window.keyboardApi = {
  getDeviceInfo: async () => ({ deviceType: 11, vendorId: 0x19f5, productId: 0xa011, productName: "WH80 (mock)" }),
  getFirmwareInfo: async () => ({ success: true, version: "123" }),
  exportConfig: async () => ({ success: true, data: { cfg: structuredClone(cfg) } }),
  enterIap: () => { out("ERROR: enterIap called"); throw new Error("no"); },
};
class Updater {
  constructor(){ this.rfFlag = 0; this.upgraderDevice = { vendorId: 0x19f5, productId: 0x8a04 }; }
  async downloadFirmware(){ out("downloadFirmware (mock stock)"); return Uint8Array.from(stock); }
  async performFirmwareUpgrade(type, bytes, progress, erase){ out("MOCK WRITE type=" + type + " erase=" + erase + " sha=" + await sha(bytes)); return { success: true }; }
}
const meta = ${JSON.stringify({ versionNumber: "123", sha256: manifest.stock.sha256, firmwareFileUrl: manifest.stock.archive_url, e2Prom: false })};
const ctx = {
  async loadFirmware(type, m){ out("NuPhy dialog opened (mock). Simulating Start in 2 s..."); setTimeout(() => new Updater().performFirmwareUpgrade(type, Uint8Array.from(stock), () => {}, false), 2000); },
  loadLatestVersionToBootDevice(){}, updateMultipleFirmwaresToLatest(){}, setCurrentUpgrader(){},
};
const mods = { 24968: { f6: Updater, ui: { WH80: 11 } }, 39006: { po: async () => meta } };
window.webpackChunkNuPhyIO = { push([, , cb]) { cb((id) => mods[id]); } };
document.getElementById("root")["__reactContainer$mock"] = { stateNode: { current: { child: { memoizedProps: { value: ctx } } } } };
</script>
<script src="/installer.js"></script></body></html>`;

createServer((req, res) => {
  const url = req.url.split("?")[0];
  const send = (type, body) => { res.writeHead(200, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
  if (url === "/") return send("text/html; charset=utf-8", page);
  if (url === "/installer.js") return send("text/javascript", script);
  if (url === "/static/js/main.b3fb29e0.js") return send("text/javascript", BUNDLE);
  res.writeHead(404); res.end();
}).listen(PORT, "127.0.0.1", () => console.log(`MOCK NuPhyIO dev harness on ${ORIGIN} (test build; no hardware access)`));
