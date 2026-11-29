// Adapter for the official NuPhyIO web app (https://drive.nuphy.io).
// Every assumption about NuPhy's page is pinned in the manifest and checked
// here; on any drift we stop rather than guess. This module performs NO
// firmware writes and never calls enterIap().
import { check, sha256Hex } from "./util.js";

const CONTEXT_METHODS = ["loadFirmware", "loadLatestVersionToBootDevice", "updateMultipleFirmwaresToLatest", "setCurrentUpgrader"];

export function createNuPhyAdapter({ win, doc, loc, fetchFn }, manifest) {
  const u = manifest.updater, usb = manifest.usb;
  const TYPE = usb.device_type;
  let req = null, mods = null;

  function checkPage() {
    check(loc.origin === u.origin, "open the official NuPhyIO page (" + u.origin + ") first");
    const expected = u.origin + u.bundle;
    check(Array.from(doc.scripts || []).some((s) => s.src === expected),
      "NuPhyIO website bundle changed (expected " + u.bundle + "). Stop: this build has not been reviewed against it");
  }

  async function checkBundleHash() {
    let bytes;
    try {
      const r = await fetchFn(u.origin + u.bundle, { cache: "force-cache", credentials: "same-origin" });
      check(r.ok, "could not re-read NuPhyIO bundle");
      bytes = new Uint8Array(await r.arrayBuffer());
    } catch (e) {
      if (e && e.name === "WH80Error") throw e;
      check(false, "could not re-read NuPhyIO bundle: " + (e && e.message));
    }
    const got = await sha256Hex(bytes);
    check(got === u.bundle_sha256, "NuPhyIO bundle content changed (SHA-256 " + got.slice(0, 12) + "...). Stop");
    return got;
  }

  function modules() {
    if (mods) return mods;
    const chunk = win[u.webpack_chunk_global];
    check(chunk && typeof chunk.push === "function", "NuPhyIO webpack runtime unavailable");
    chunk.push([["wh80-caps-colour-" + Date.now() + "-" + Math.random().toString(36).slice(2)], {}, (r) => { req = r; }]);
    check(typeof req === "function", "webpack module loader unavailable");
    const um = req(u.updater_module), mm = req(u.metadata_module);
    const Updater = um && um[u.updater_export];
    const devEnum = um && um[u.device_enum_export];
    const po = mm && mm[u.metadata_export];
    check(typeof Updater === "function" && Updater.prototype &&
      typeof Updater.prototype.performFirmwareUpgrade === "function" &&
      typeof Updater.prototype.downloadFirmware === "function", "unexpected NuPhyIO updater module; stop");
    check(devEnum && devEnum.WH80 === TYPE, "unexpected NuPhyIO device table; stop");
    check(typeof po === "function", "unexpected NuPhyIO metadata module; stop");
    mods = { Updater, po };
    return mods;
  }

  function keyboardApi() {
    const a = win.keyboardApi;
    check(a && ["getDeviceInfo", "getFirmwareInfo", "exportConfig", "enterIap"].every((k) => typeof a[k] === "function"),
      "connect and authorise your WH80 on the NuPhyIO page first (wired USB mode)");
    return a;
  }

  async function checkDevice() {
    const a = keyboardApi();
    const info = await a.getDeviceInfo();
    check(info && Number(info.deviceType) === TYPE, "connected device is not a WH80 (device type " + (info && info.deviceType) + ")");
    check(Number(info.vendorId) === parseInt(usb.application_vid, 16) && Number(info.productId) === parseInt(usb.application_pid, 16),
      "not the expected wired WH80 (" + usb.application_vid + ":" + usb.application_pid + "). Use a direct USB cable, not the 2.4 GHz dongle or Bluetooth");
    const fw = await a.getFirmwareInfo();
    check(fw && fw.success, "could not read firmware version");
    return { api: a, firmware: String(fw.version), productName: info.productName || "WH80" };
  }

  async function exportConfig() {
    const r = await keyboardApi().exportConfig();
    check(r && r.success && r.data && Array.isArray(r.data.cfg), "configuration export failed");
    return r.data.cfg;
  }

  async function officialMetadata() {
    const meta = await modules().po(TYPE);
    check(meta && String(meta.versionNumber) === manifest.firmware, "NuPhy's latest release is no longer V" + manifest.firmware + "; this build cannot be used");
    check(meta.sha256 === manifest.stock.sha256, "official metadata hash differs; stop");
    check(meta.firmwareFileUrl === manifest.stock.archive_url, "official download URL differs; stop");
    check(meta.e2Prom === u.normalized_e2prom, "official metadata requests EEPROM erase; stop");
    return meta;
  }

  async function downloadStock(meta) {
    const bytes = await new (modules().Updater)().downloadFirmware(TYPE, meta);
    check(bytes instanceof Uint8Array, "NuPhy's downloader returned unexpected data");
    return bytes;
  }

  function findUpdateContext() {
    const el = doc.getElementById("root");
    const key = Object.keys(el || {}).find((k) => k.startsWith("__reactContainer$"));
    const container = key && el[key];
    const root = (container && container.stateNode && container.stateNode.current) || container;
    check(root, "NuPhyIO React tree unavailable");
    const stack = [root], seen = new Set(), found = new Set();
    while (stack.length) {
      const f = stack.pop();
      if (!f || seen.has(f)) continue;
      seen.add(f);
      const v = f.memoizedProps && f.memoizedProps.value;
      if (v && CONTEXT_METHODS.every((k) => typeof v[k] === "function")) found.add(v);
      if (f.sibling) stack.push(f.sibling);
      if (f.child) stack.push(f.child);
    }
    check(found.size === 1, "could not uniquely identify NuPhy's firmware-update context");
    return [...found][0];
  }

  return { checkPage, checkBundleHash, modules, keyboardApi, checkDevice, exportConfig, officialMetadata, downloadStock, findUpdateContext };
}
