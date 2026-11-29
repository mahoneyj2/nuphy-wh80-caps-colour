// REFERENCE TEMPLATE ONLY. Personal backup fingerprint deliberately removed.
// Replace placeholder only after verifying and saving the specific user's current backup.
// Do not distribute this as a drop-in installer. See HANDOVER.md.
// Experimental NuPhy WH80 V123 Caps Lock colour patch.
// Paste into the console on the authorised https://drive.nuphy.io/ page.
// Loading this script DOES NOT flash anything.
// 1. await wh80CapsRed.prepare()   (read-only)
// 2. await wh80CapsRed.start()     (explicit confirmation; opens NuPhy's own update dialog)
// 3. After the update and reconnect, paste the script again and run:
//    await wh80CapsRed.verifySettings()
//
// The stock binary is downloaded and checked by NuPhy's updater.
// Only the 6 changed bytes at the verified Caps Lock RGB call are substituted,
// after NuPhy's normal stock SHA-256 check and before its erase/write/verify.
// The recovery button and bootloader acceptance are NOT hardware-tested.
// Custom firmware may brick the keyboard or affect warranty/settings.
// Keep the verified V123 configuration export and a spare keyboard.
// Never interrupt an update. Do not use wireless, a USB hub, or an RF/dongle update.
// Reload the page before starting any ordinary stock firmware update.
(() => {
  "use strict";
  const STOCK = "d11bbbf33ada74e1cd72644b9e9fd23022bf0685c11eb43f9135ca7ccc408970";
  const RED = "6b6895791693d74320fdb02c0744afe022ad7acb09ae6d58012469fefaa2d789";
  const SETTINGS = "__VERIFIED_CONFIG_FINGERPRINT__";
  const SIZE = 141056, OFFSET = 0xA710, TYPE = 11;
  const OLD = [0x13,0x06,0xb0,0x0f,0x93,0x05,0x80,0x0e,0x3d,0x45];
  const NEW = [0x13,0x06,0,0,0x13,0x05,0xf0,0x0f,0x81,0x45];
  const FIELDS = "adfhkmnrt".split("");
  const CHECK_FIELDS = "adfhkmnprtv".split("");
  const URL = "https://cdn.nuphy.io/image/2026/11/03/8240aecd64914fa39b951fd5c59cea65.zip";
  const fail = msg => { throw new Error("WH80: " + msg); };
  const check = (ok, msg) => { if (!ok) fail(msg); };
  const sha = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), x => x.toString(16).padStart(2,"0")).join("");
  const hashText = s => sha(new TextEncoder().encode(s));
  let armed = false, prepared = false, used = false;
  check(location.origin === "https://drive.nuphy.io", "Open the official NuPhyIO page first.");
  check(!window.wh80CapsRed, "Already loaded. Reload the page before loading again.");
  // Restrict to the exact NuPhyIO bundle examined during reverse engineering.
  check(Array.from(document.scripts).some(s => s.src === location.origin + "/static/js/main.b3fb29e0.js"),
    "NuPhyIO bundle changed. Stop and ask for a review.");
  let req;
  window.webpackChunkNuPhyIO.push([["wh80-caps-red-" + Date.now()], {}, r => { req = r; }]);
  check(typeof req === "function", "Webpack module loader unavailable.");
  const mod = req(24968), updaterClass = mod.f6, originalUpgrade = updaterClass?.prototype?.performFirmwareUpgrade;
  check(mod.ui.WH80 === TYPE && typeof originalUpgrade === "function" &&
    typeof updaterClass.prototype.downloadFirmware === "function" && typeof req(39006).po === "function",
    "Unexpected NuPhyIO updater; stop.");
  const api = () => {
    const a = window.keyboardApi;
    check(a && typeof a.getDeviceInfo === "function" && typeof a.getFirmwareInfo === "function" &&
      typeof a.exportConfig === "function" && typeof a.enterIap === "function",
      "Connect and authorise your WH80 in wired mode.");
    return a;
  };
  const checkDevice = async () => {
    const a = api(), info = await a.getDeviceInfo();
    check(Number(info.deviceType) === TYPE && Number(info.vendorId) === 0x19f5 &&
      Number(info.productId) === 0xa011, "Not the expected wired WH80 (19F5:A011).");
    const fw = await a.getFirmwareInfo();
    check(fw.success && String(fw.version) === "123", "Expected firmware V123.");
    return a;
  };
  // Does not write to the keyboard. Checks all profile fields and compares
  // the current exported settings with the supplied/validated pre-patch export.
  const verifySettings = async () => {
    const a = await checkDevice();
    const response = await a.exportConfig();
    const cfg = response?.data?.cfg;
    check(response.success && Array.isArray(cfg) && cfg.length === 3, "Expected 3 complete configuration profiles.");
    for (const p of cfg) {
      check(p.p === "11" && atob(p.v) === "123", "Unexpected configuration type or version.");
      const checks = JSON.parse(atob(p.c));
      check(Object.keys(checks).sort().join("") === CHECK_FIELDS.join(""), "Unexpected profile checksum keys.");
      check(Object.keys(p).sort().join("") === ("c" + CHECK_FIELDS.join("")).split("").sort().join(""), "Unexpected profile fields.");
      for (const k of CHECK_FIELDS)
        check(typeof p[k] === "string" && await hashText(p[k]) === checks[k], "Profile checksum failed: " + k);
    }
    const digest = await hashText(JSON.stringify(cfg.map(p => FIELDS.map(k => p[k]))));
    check(digest === SETTINGS, "Current settings differ from the supplied backup. STOP; do not flash.");
    return { firmware: "123", profiles: 3, settings: "all exported settings match verified backup", integrity: "33/33" };
  };
  const findContext = () => {
    const el = document.getElementById("root");
    const key = Object.keys(el || {}).find(k => k.startsWith("__reactContainer$"));
    const container = key && el[key];
    const root = container?.stateNode?.current || container;
    check(root, "NuPhyIO React tree unavailable.");
    const stack = [root], visited = new Set(), contexts = new Set();
    while (stack.length) {
      const f = stack.pop();
      if (!f || visited.has(f)) continue;
      visited.add(f);
      const v = f.memoizedProps?.value;
      if (v && ["loadFirmware", "loadLatestVersionToBootDevice", "updateMultipleFirmwaresToLatest", "setCurrentUpgrader"]
        .every(k => typeof v[k] === "function")) contexts.add(v);
      if (f.sibling) stack.push(f.sibling);
      if (f.child) stack.push(f.child);
    }
    check(contexts.size === 1, "Could not uniquely identify NuPhy's firmware update context.");
    return [...contexts][0];
  };
  const patch = async bytes => {
    check(bytes instanceof Uint8Array && bytes.length === SIZE && await sha(bytes) === STOCK, "Stock firmware hash/size mismatch.");
    check(OLD.every((v, i) => bytes[OFFSET+i] === v), "Expected Caps Lock instruction bytes missing.");
    const result = Uint8Array.from(bytes);
    result.set(NEW, OFFSET);
    check(await sha(result) === RED, "Patched firmware hash mismatch.");
    check(result.reduce((n,v,i) => n + (v !== bytes[i] ? 1 : 0), 0) === 6, "Not exactly six byte changes.");
    return result;
  };
  let metadata;
  const prepare = async () => {
    check(!armed && !used, "Reload page to reset this installer.");
    const settings = await verifySettings();
    findContext();
    metadata = await req(39006).po(TYPE);
    check(metadata?.versionNumber === "123" && metadata?.sha256 === STOCK &&
      metadata?.firmwareFileUrl === URL && metadata?.e2Prom === false, "Official metadata differs; STOP.");
    const bytes = await new updaterClass().downloadFirmware(TYPE, metadata);
    await patch(bytes);
    prepared = true;
    const result = {...settings, stock: STOCK, red: RED, changedBytes: 6, eraseEEPROM: false, ready: true};
    console.log("WH80 read-only preparation passed.", result);
    return result;
  };
  const start = async () => {
    check(prepared && !armed && !used, "Run await wh80CapsRed.prepare() first; reload if an attempt was already started.");
    const a = await checkDevice();
    await verifySettings();
    const ctx = findContext();
    check(updaterClass.prototype.performFirmwareUpgrade === originalUpgrade, "Updater was modified by something else.");
    if (prompt("EXPERIMENTAL: Custom firmware can permanently disable the keyboard.\n" +
      "Continue only with your verified V123 backup, a stable direct USB cable, and a spare keyboard.\n" +
      "Physical recovery has NOT been proven. Type FLASH WH80 V123 RED to proceed.") !== "FLASH WH80 V123 RED") {
      console.log("WH80: cancelled; no firmware writes.");
      return;
    }
    armed = true;
    // This wrapper runs only after NuPhy's download/hash validation and bootloader discovery.
    // On any surprise abort BEFORE calling the original erase/write routine.
    updaterClass.prototype.performFirmwareUpgrade = async function(type, bytes, progress, eraseEEPROM) {
      check(armed && !used, "Patch not armed, or already used.");
      check(type === TYPE && eraseEEPROM === false && this.rfFlag === 0, "Unexpected firmware target or EEPROM erase flag.");
      const boot = this.upgraderDevice;
      check(boot && Number(boot.vendorId) === 0x19f5 && Number(boot.productId) === 0x8a04,
        "Expected WH80 bootloader 19F5:8A04 not found. No erase/write issued by patch.");
      const red = await patch(bytes);
      used = true;
      console.log("WH80: verified six-byte patch; starting NuPhy's normal erase/write/verify. DO NOT DISCONNECT.");
      // Intentionally use the original updater's untouched protocol and progress callback.
      return originalUpgrade.call(this, type, red, progress, false);
    };
    try {
      // Calls the official firmware context so its own confirmation/export dialog
      // and automatic configuration backup/restore remain active.
      await ctx.loadFirmware(TYPE, {...metadata, e2Prom:false}, a, "WH80 V123 Caps Lock patch");
      console.log("WH80: patch armed. Review NuPhy's update dialog. Only click Start if you accept the risk.");
    } catch (err) {
      // Do not alter the live updater after its erase/write sequence has begun.
      if (!used) {
        updaterClass.prototype.performFirmwareUpgrade = originalUpgrade;
        armed = false;
      }
      throw err;
    }
  };
  window.wh80CapsRed = Object.freeze({prepare, start, verifySettings});
  console.log("WH80 helper loaded. No flash performed. Run: await wh80CapsRed.prepare()");
})();
