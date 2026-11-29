// Installer workflow / state machine. UI-agnostic: every side effect goes
// through injected hooks so it can be tested offline with mocks.
//
//   1 checkKeyboard()            read-only
//   2 createBackup()             read-only on the keyboard; saves a local file
//   3 verifyBackupFile(text)     read-only; proves the saved file is a usable copy
//   4 setColour(c) + prepare()   read-only; NuPhy downloads + hash-checks stock, we build the candidate
//   5 arm()                      typed confirmation, then opens NuPhy's OWN update dialog
//   6 (user clicks NuPhy's Start) NuPhy's native updater erases/writes/verifies the candidate
//   7 verifyAfter([text])        read-only; compares settings with the backup
//
// Nothing before step 6 can write firmware. The updater hook is one-shot,
// self-disarms on timeout, and refuses any target other than the wired WH80
// bootloader with EEPROM erase off.
import { check, fail } from "./util.js";
import { parseColour, representable, nearestRepresentable, toHexColour } from "./colour.js";
import { validateExport, diffExports, describeDiff, serialiseBackup, parseBackupText, backupFileName } from "./config.js";
import { buildCandidate } from "./patch.js";
import { selectManifest } from "./manifest.js";

export const ARM_TIMEOUT_MS = 10 * 60 * 1000;

export function confirmationPhrase(manifest, rgbHex) {
  return "FLASH WH80 V" + manifest.firmware + " " + rgbHex;
}

export function riskText(manifest, prep) {
  return [
    "EXPERIMENTAL, UNOFFICIAL FIRMWARE MODIFICATION - NOT SUPPORTED BY NUPHY.",
    "It can leave your keyboard unusable. Physical recovery has NOT been proven. You accept all risk.",
    "",
    "Keyboard: NuPhy WH80, main firmware V" + manifest.firmware + " (RF/dongle firmware is not touched)",
    "Caps Lock colour: " + prep.rgb + (prep.hardwareTested ? " (hardware-tested preset)" : " (GENERATED - never tested on hardware)"),
    "Stock SHA-256:     " + prep.stockSha,
    "Candidate SHA-256: " + prep.candidateSha,
    "Bytes changed: " + prep.changedBytes + ", EEPROM erase: NO",
    "",
    "Use a direct USB cable and stable power. Do not unplug, sleep or close the tab during the update.",
    "Type exactly:  " + confirmationPhrase(manifest, prep.rgb),
  ].join("\n");
}

export function createInstaller({ win, manifests, createAdapter, hooks }) {
  const log = hooks.log || (() => {});
  const st = {
    manifest: null, adapter: null, device: null,
    backupSaved: false, backupVerified: false, snapshot: null, fingerprint: null,
    colour: null, prepared: null, meta: null,
    armed: false, used: false, disarmTimer: null,
    Updater: null, original: null,
  };

  function requireIdle() {
    check(!st.armed && !st.used, "an update was armed or started; reload the page before doing anything else");
  }

  async function freshValidatedExport() {
    const a = await st.adapter.exportConfig();
    const b = await st.adapter.exportConfig();
    const cfgM = st.manifest.config, fw = st.manifest.firmware;
    const sa = await validateExport(a, cfgM, fw);
    await validateExport(b, cfgM, fw);
    const d = diffExports(a, b, cfgM.checked_fields);
    check(d.length === 0, "two consecutive exports differ (" + describeDiff(d) + "); settings are not stable, stop");
    return { cfg: a, summary: sa };
  }

  async function checkKeyboard() {
    requireIdle();
    const api = win.keyboardApi;
    check(api && typeof api.getFirmwareInfo === "function", "connect and authorise your WH80 on the NuPhyIO page first (wired USB mode)");
    const fw = await api.getFirmwareInfo();
    check(fw && fw.success, "could not read firmware version");
    const manifest = selectManifest(manifests, fw.version);
    const adapter = createAdapter(manifest);
    adapter.checkPage();
    adapter.modules();
    const dev = await adapter.checkDevice();
    check(dev.firmware === manifest.firmware, "firmware changed while checking");
    if (st.manifest !== manifest) {
      Object.assign(st, { backupSaved: false, backupVerified: false, snapshot: null, fingerprint: null, prepared: null });
    }
    st.manifest = manifest; st.adapter = adapter; st.device = dev;
    log("Keyboard OK: WH80 wired, firmware V" + manifest.firmware + ".");
    return { firmware: manifest.firmware, status: manifest.status, presets: manifest.presets.map((p) => ({ name: p.name, rgb: p.rgb, hardwareTested: p.hardware_tested })) };
  }

  function requireDevice() {
    check(st.adapter && st.manifest, "run step 1 (check keyboard) first");
  }

  async function createBackup() {
    requireIdle(); requireDevice();
    await st.adapter.checkDevice();
    const { cfg, summary } = await freshValidatedExport();
    const name = backupFileName(st.manifest.firmware, summary.fingerprint);
    await hooks.saveFile(name, serialiseBackup(cfg));
    Object.assign(st, { snapshot: cfg, fingerprint: summary.fingerprint, backupSaved: true, backupVerified: false, prepared: null });
    log("Backup offered for download as " + name + ". Now select that file in step 3 to prove it was saved.");
    return { fileName: name, profiles: summary.profiles, integrityChecks: summary.integrityChecks, fingerprint: summary.fingerprint };
  }

  // Accepts this tool's backup or an existing NuPhyIO export. Compares it with
  // two fresh exports from the keyboard; they must be identical.
  async function verifyBackupFile(text) {
    requireIdle(); requireDevice();
    const fileCfg = parseBackupText(text);
    const fileSum = await validateExport(fileCfg, st.manifest.config, st.manifest.firmware);
    await st.adapter.checkDevice();
    const live = await freshValidatedExport();
    const d = diffExports(fileCfg, live.cfg, st.manifest.config.checked_fields);
    check(d.length === 0, "the selected backup does not match the keyboard's current settings (" + describeDiff(d) + "). Make a new backup");
    check(serialiseBackup(fileCfg) === serialiseBackup(live.cfg), "backup is not an exact copy of the current export");
    Object.assign(st, { snapshot: live.cfg, fingerprint: fileSum.fingerprint, backupVerified: true, prepared: null });
    log("Backup verified: " + fileSum.integrityChecks + " field checksums OK and identical to the keyboard.");
    return { profiles: fileSum.profiles, integrityChecks: fileSum.integrityChecks, fingerprint: fileSum.fingerprint };
  }

  function setColour(input) {
    requireIdle();
    const rgb = Array.isArray(input) ? input.slice() : parseColour(input);
    if (!representable(rgb)) {
      const near = toHexColour(nearestRepresentable(rgb));
      fail(toHexColour(rgb) + " cannot be encoded in the firmware's 10-byte slot. Nearest that fits: " + near);
    }
    st.colour = rgb; st.prepared = null;
    return toHexColour(rgb);
  }

  async function prepare() {
    requireIdle(); requireDevice();
    check(st.backupVerified, "save and verify a backup first (steps 2 and 3)");
    check(st.colour, "choose a colour first");
    st.adapter.checkPage();
    await st.adapter.checkBundleHash();
    st.adapter.modules();
    st.adapter.findUpdateContext();
    const dev = await st.adapter.checkDevice();
    check(dev.firmware === st.manifest.firmware, "firmware version changed; start again");
    const meta = await st.adapter.officialMetadata();
    const stock = await st.adapter.downloadStock(meta);
    const prep = await buildCandidate(stock, st.manifest, st.colour);
    st.meta = meta; st.prepared = prep;
    const report = {
      firmware: st.manifest.firmware, colour: prep.rgb, hardwareTested: prep.hardwareTested,
      stockSha: prep.stockSha, candidateSha: prep.candidateSha, changedBytes: prep.changedBytes,
      slot: prep.asm, eraseEEPROM: false, backupFingerprint: st.fingerprint, ready: true,
    };
    log("Prepared (read-only). Candidate " + prep.candidateSha + (prep.hardwareTested ? " [hardware-tested]" : " [UNTESTED colour]"));
    return report;
  }

  function restoreUpdater() {
    if (st.Updater && st.original) st.Updater.prototype.performFirmwareUpgrade = st.original;
    if (st.disarmTimer && hooks.clearTimeout) hooks.clearTimeout(st.disarmTimer);
    st.disarmTimer = null;
  }

  function disarm(reason) {
    if (!st.armed) return { armed: false, used: st.used };
    if (st.used) return { armed: true, used: true, message: "update already started; do not interrupt it" };
    restoreUpdater();
    st.armed = false;
    log("Disarmed" + (reason ? " (" + reason + ")" : "") + ". NuPhy's updater is back to normal; no firmware was written.");
    return { armed: false, used: false };
  }

  async function arm() {
    requireIdle(); requireDevice();
    const prep = st.prepared;
    check(prep, "run prepare first");
    const manifest = st.manifest, usb = manifest.usb, TYPE = usb.device_type;
    const dev = await st.adapter.checkDevice();
    check(dev.firmware === manifest.firmware, "firmware version changed; start again");
    const live = await freshValidatedExport();
    const d = diffExports(st.snapshot, live.cfg, manifest.config.checked_fields);
    if (d.length) {
      st.backupVerified = false; st.prepared = null;
      fail("settings changed since your backup (" + describeDiff(d) + "). Nothing was written. Make and verify a new backup");
    }
    const ctx = st.adapter.findUpdateContext();
    const { Updater } = st.adapter.modules();
    const original = Updater.prototype.performFirmwareUpgrade;
    check(st.original === null || st.original === original, "NuPhy's updater was modified by something else; reload");
    const phrase = confirmationPhrase(manifest, prep.rgb);
    const answer = await hooks.confirmPhrase(riskText(manifest, prep), phrase);
    if (answer !== phrase) {
      log("Cancelled; nothing armed, no firmware written.");
      return { armed: false, cancelled: true };
    }
    // Re-check that nothing moved while the dialog was open.
    check(Updater.prototype.performFirmwareUpgrade === original, "NuPhy's updater changed while confirming; reload");
    st.Updater = Updater; st.original = original; st.armed = true;
    const bootVid = parseInt(usb.bootloader_vid, 16), bootPid = parseInt(usb.bootloader_pid, 16);
    const expectedSha = prep.candidateSha, rgb = st.colour;

    // Runs only when NuPhy's own updater reaches its write step: after its
    // download/SHA check and bootloader discovery, before erase/write/verify.
    // Any surprise throws BEFORE the original routine is called.
    Updater.prototype.performFirmwareUpgrade = async function (type, bytes, progress, eraseEEPROM) {
      check(st.armed && !st.used, "Caps Lock patch not armed or already used; reload the page");
      check(type === TYPE && eraseEEPROM === false && this.rfFlag === 0, "unexpected firmware target or EEPROM-erase flag; nothing written");
      const boot = this.upgraderDevice;
      check(boot && Number(boot.vendorId) === bootVid && Number(boot.productId) === bootPid,
        "expected WH80 bootloader " + usb.bootloader_vid + ":" + usb.bootloader_pid + " not found; nothing written by this tool");
      const built = await buildCandidate(bytes, manifest, rgb);
      check(built.candidateSha === expectedSha, "candidate differs from the prepared one; nothing written");
      st.used = true;
      if (st.disarmTimer && hooks.clearTimeout) hooks.clearTimeout(st.disarmTimer);
      st.disarmTimer = null;
      log("Verified " + built.changedBytes + "-byte patch; handing to NuPhy's normal erase/write/verify. DO NOT DISCONNECT.");
      return original.call(this, type, built.candidate, progress, false);
    };
    if (hooks.setTimeout) st.disarmTimer = hooks.setTimeout(() => disarm("timeout"), ARM_TIMEOUT_MS);
    try {
      await ctx.loadFirmware(TYPE, Object.assign({}, st.meta, { e2Prom: false }), dev.api, "WH80 V" + manifest.firmware + " Caps Lock " + prep.rgb);
    } catch (e) {
      if (!st.used) disarm("NuPhy dialog failed to open");
      throw e;
    }
    log("Armed. NuPhy's update dialog is open. Click its Start button only if you accept the risk; use Disarm to back out.");
    return { armed: true };
  }

  async function verifyAfter(backupText) {
    check(!(st.armed && !st.used), "disarm first (update is armed but not started)");
    let ref = st.snapshot, source = "this session's backup";
    if (backupText !== undefined) { ref = parseBackupText(backupText); source = "the selected backup file"; }
    check(ref, "select your backup file to compare against");
    if (!st.adapter) await checkKeyboard();
    const dev = await st.adapter.checkDevice();
    check(dev.firmware === st.manifest.firmware, "keyboard reports V" + dev.firmware + ", expected V" + st.manifest.firmware);
    await validateExport(ref, st.manifest.config, st.manifest.firmware);
    const live = await freshValidatedExport();
    const d = diffExports(ref, live.cfg, st.manifest.config.checked_fields);
    const result = { firmware: dev.firmware, identical: d.length === 0, differences: d, comparedWith: source };
    log(d.length ? "Settings differ from " + source + ": " + describeDiff(d) : "All exported settings match " + source + ".");
    return result;
  }

  function status() {
    return {
      firmware: st.manifest && st.manifest.firmware, keyboardChecked: !!st.device,
      backupSaved: st.backupSaved, backupVerified: st.backupVerified, fingerprint: st.fingerprint,
      colour: st.colour && toHexColour(st.colour), prepared: !!st.prepared,
      hardwareTested: !!(st.prepared && st.prepared.hardwareTested), armed: st.armed, used: st.used,
    };
  }

  return { checkKeyboard, createBackup, verifyBackupFile, setColour, prepare, arm, disarm: () => disarm("user"), verifyAfter, status };
}
