import { test } from "node:test";
import assert from "node:assert/strict";
import { createInstaller, confirmationPhrase, ARM_TIMEOUT_MS } from "../src/installer.js";
import { createNuPhyAdapter } from "../src/nuphy.js";
import { serialiseBackup } from "../src/config.js";
import { mockPage, makeConfig, makeProfile, b64, sha } from "./fixtures.js";

function setup(pageOpts = {}, { answer = "auto", manifests } = {}) {
  const page = mockPage(pageOpts);
  const saved = [], logs = [], timers = [];
  const hooks = {
    log: (m) => logs.push(m),
    saveFile: async (name, text) => saved.push({ name, text }),
    confirmPhrase: async (msg, phrase) => { page.lastPrompt = msg; return answer === "auto" ? phrase : answer; },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].cleared = true; },
  };
  const inst = createInstaller({
    win: page.win, manifests: manifests || [page.manifest], hooks,
    createAdapter: (m) => createNuPhyAdapter({ win: page.win, doc: page.doc, loc: page.loc, fetchFn: page.fetchFn }, m),
  });
  return { page, inst, saved, logs, timers, calls: page.calls };
}

async function toPrepared(s, colour = "#FF0000") {
  await s.inst.checkKeyboard();
  await s.inst.createBackup();
  await s.inst.verifyBackupFile(s.saved.at(-1).text);
  s.inst.setColour(colour);
  return s.inst.prepare();
}

// Simulates NuPhy's dialog Start button: the native flow constructs an
// updater (after bootloader discovery) and calls performFirmwareUpgrade.
function nativeStart(s, { type = 11, erase = false, rf = 0, pid = 0x8a04, bytes = s.page.stock } = {}) {
  const u = new s.page.Updater();
  u.rfFlag = rf; u.upgraderDevice = { vendorId: 0x19f5, productId: pid };
  return u.performFirmwareUpgrade(type, Uint8Array.from(bytes), () => {}, erase);
}

test("happy path: read-only until Start, then one exact write with EEPROM erase off", async () => {
  const s = setup();
  const report = await toPrepared(s);
  assert.equal(report.ready, true);
  assert.equal(report.hardwareTested, true);
  assert.equal(report.eraseEEPROM, false);
  assert.equal(s.calls.writes.length, 0, "prepare must not write");
  assert.equal(s.calls.dialogs, 0, "prepare must not open NuPhy's dialog");
  assert.equal(s.calls.enterIap, 0);
  assert.equal(s.saved.length, 1);
  assert.match(s.saved[0].name, /^WH80_V123_backup_\d{4}-\d\d-\d\d_[0-9a-f]{8}\.json$/);
  assert.deepEqual(JSON.parse(s.saved[0].text), makeConfig(), "backup is exactly the export, in NuPhy format");

  const armed = await s.inst.arm();
  assert.equal(armed.armed, true);
  assert.equal(s.calls.dialogs, 1);
  assert.equal(s.calls.lastLoad.type, 11);
  assert.equal(s.calls.lastLoad.meta.e2Prom, false);
  assert.equal(s.calls.writes.length, 0, "arming must not write");
  assert.match(s.page.lastPrompt, /NOT SUPPORTED BY NUPHY/);
  assert.match(s.page.lastPrompt, new RegExp(report.candidateSha));

  await nativeStart(s);
  assert.equal(s.calls.writes.length, 1);
  assert.equal(s.calls.writes[0].erase, false);
  assert.equal(s.calls.writes[0].sha, s.page.manifest.presets[0].patched_sha256);
  assert.equal(s.calls.enterIap, 0, "this tool never calls enterIap itself");
  assert.equal(s.timers[0].cleared, true, "auto-disarm timer cleared once used");

  await assert.rejects(nativeStart(s), /already used/, "one-shot");
  assert.equal(s.calls.writes.length, 1);
  await assert.rejects(s.inst.prepare(), /reload the page/);
  await assert.rejects(s.inst.arm(), /reload the page/);

  const after = await s.inst.verifyAfter();
  assert.equal(after.identical, true);
});

test("custom untested colour flows through and is labelled untested", async () => {
  const s = setup();
  const r = await toPrepared(s, "#00FF00");
  assert.equal(r.hardwareTested, false);
  assert.match(s.inst.status().colour, /#00FF00/);
  await s.inst.arm();
  assert.match(s.page.lastPrompt, /GENERATED - never tested/);
  assert.match(s.page.lastPrompt, /FLASH WH80 V123 #00FF00/);
  await nativeStart(s);
  assert.equal(s.calls.writes[0].sha, r.candidateSha);
});

test("colour that does not fit is refused with a suggestion", () => {
  const s = setup();
  assert.throws(() => s.inst.setColour("#FF69B4"), /Nearest that fits: #DA69DA/);
});

test("cancelling the confirmation arms nothing", async () => {
  for (const answer of [null, "", "flash wh80 v123 #ff0000", "FLASH WH80 V123 #00FF00"]) {
    const s = setup({}, { answer });
    await toPrepared(s);
    const r = await s.inst.arm();
    assert.equal(r.cancelled, true);
    assert.equal(s.calls.dialogs, 0);
    await nativeStart(s);
    assert.equal(s.calls.writes[0].sha, sha(s.page.stock), "updater untouched: native stock behaviour");
  }
});

test("disarm restores NuPhy's updater exactly", async () => {
  const s = setup();
  const original = s.page.Updater.prototype.performFirmwareUpgrade;
  await toPrepared(s);
  await s.inst.arm();
  assert.notEqual(s.page.Updater.prototype.performFirmwareUpgrade, original);
  assert.equal(s.inst.disarm().armed, false);
  assert.equal(s.page.Updater.prototype.performFirmwareUpgrade, original);
  await nativeStart(s);
  assert.equal(s.calls.writes[0].sha, sha(s.page.stock));
});

test("auto-disarm after timeout", async () => {
  const s = setup();
  const original = s.page.Updater.prototype.performFirmwareUpgrade;
  await toPrepared(s);
  await s.inst.arm();
  assert.equal(s.timers[0].ms, ARM_TIMEOUT_MS);
  s.timers[0].fn();
  assert.equal(s.page.Updater.prototype.performFirmwareUpgrade, original);
  assert.equal(s.inst.status().armed, false);
});

test("dialog failure disarms", async () => {
  const s = setup({ loadFirmwareThrows: true });
  const original = s.page.Updater.prototype.performFirmwareUpgrade;
  await toPrepared(s);
  await assert.rejects(s.inst.arm(), /dialog failed/);
  assert.equal(s.page.Updater.prototype.performFirmwareUpgrade, original);
});

test("armed wrapper refuses wrong target, EEPROM erase, RF flag, wrong bootloader, wrong bytes", async () => {
  const s = setup();
  await toPrepared(s);
  await s.inst.arm();
  await assert.rejects(nativeStart(s, { type: 12 }), /unexpected firmware target/);
  await assert.rejects(nativeStart(s, { erase: true }), /EEPROM/);
  await assert.rejects(nativeStart(s, { rf: 1 }), /unexpected firmware target/);
  await assert.rejects(nativeStart(s, { pid: 0x8a05 }), /bootloader/);
  const bad = Uint8Array.from(s.page.stock); bad[5] ^= 1;
  await assert.rejects(nativeStart(s, { bytes: bad }), /hash mismatch/);
  assert.equal(s.calls.writes.length, 0);
  await nativeStart(s);
  assert.equal(s.calls.writes.length, 1);
});

test("no backup, unverified backup or no colour: prepare refuses", async () => {
  let s = setup();
  await s.inst.checkKeyboard();
  await assert.rejects(s.inst.prepare(), /backup first/);
  await s.inst.createBackup();
  await assert.rejects(s.inst.prepare(), /backup first/, "a download click alone is not proof");
  await assert.rejects(s.inst.arm(), /prepare first/);
  s = setup();
  await assert.rejects(s.inst.createBackup(), /check keyboard/);
  s = setup();
  await s.inst.checkKeyboard(); await s.inst.createBackup(); await s.inst.verifyBackupFile(s.saved[0].text);
  await assert.rejects(s.inst.prepare(), /choose a colour/);
});

test("backup file that differs from the keyboard is rejected", async () => {
  const s = setup();
  await s.inst.checkKeyboard();
  const other = makeConfig(); other[2] = makeProfile(2, { h: b64("another macro") });
  await assert.rejects(s.inst.verifyBackupFile(serialiseBackup(other)), /does not match.*profile 3 'h'/);
  await assert.rejects(s.inst.verifyBackupFile("not json"), /not valid JSON/);
  await assert.rejects(s.inst.verifyBackupFile(serialiseBackup(makeConfig(3, { version: "114" }))), /stale export/);
  assert.equal(s.inst.status().backupVerified, false);
});

test("an existing NuPhyIO export can be used as the backup", async () => {
  const s = setup();
  await s.inst.checkKeyboard();
  const r = await s.inst.verifyBackupFile(JSON.stringify(makeConfig()));
  assert.equal(r.integrityChecks, 33);
  assert.equal(s.inst.status().backupVerified, true);
});

test("unstable consecutive exports stop the backup", async () => {
  const s = setup();
  await s.inst.checkKeyboard();
  let n = 0;
  s.page.api.exportConfig = async () => ({ success: true, data: { cfg: n++ % 2 ? makeConfig() : [makeProfile(0, { f: b64("x") }), ...makeConfig().slice(1)] } });
  await assert.rejects(s.inst.createBackup(), /consecutive exports differ/);
  assert.equal(s.saved.length, 0);
});

test("settings changed after backup: arming refuses and demands a new backup", async () => {
  const s = setup();
  await toPrepared(s);
  s.page.setConfig([makeProfile(0, { r: b64("new actuation") }), ...makeConfig().slice(1)]);
  await assert.rejects(s.inst.arm(), /settings changed since your backup \(profile 1 'r'/);
  assert.equal(s.calls.dialogs, 0);
  assert.equal(s.inst.status().backupVerified, false);
  await assert.rejects(s.inst.prepare(), /backup first/);
});

test("wrong device: dongle / wrong type / unsupported firmware", async () => {
  let s = setup({ device: { deviceType: 11, vendorId: 0x19f5, productId: 0xa012 } });
  await assert.rejects(s.inst.checkKeyboard(), /expected wired WH80/);
  s = setup({ device: { deviceType: 7, vendorId: 0x19f5, productId: 0xa011 } });
  await assert.rejects(s.inst.checkKeyboard(), /not a WH80/);
  s = setup({ firmware: "124" });
  await assert.rejects(s.inst.checkKeyboard(), /V124 is not supported/);
  s = setup();
  delete s.page.win.keyboardApi;
  await assert.rejects(s.inst.checkKeyboard(), /connect and authorise/);
});

test("website drift: different bundle name or content, missing modules, ambiguous context", async () => {
  let s = setup({ bundleSrc: "/static/js/main.deadbeef.js" });
  await assert.rejects(s.inst.checkKeyboard(), /bundle changed/);
  s = setup({ bundle: Buffer.from("modified bundle") });
  await assert.rejects(toPrepared(s), /bundle content changed/);
  s = setup({ contexts: 2 });
  await assert.rejects(toPrepared(s), /uniquely identify/);
  s = setup({ contexts: 0 });
  await assert.rejects(toPrepared(s), /uniquely identify/);
  s = setup();
  s.page.win.webpackChunkNuPhyIO = undefined;
  await assert.rejects(s.inst.checkKeyboard(), /webpack runtime unavailable/);
});

test("official metadata drift stops preparation", async () => {
  for (const [meta, re] of [[{ e2Prom: true }, /EEPROM erase/], [{ versionNumber: "124" }, /no longer V123/],
    [{ sha256: "0".repeat(64) }, /metadata hash/], [{ firmwareFileUrl: "https://x.invalid/a.zip" }, /download URL/]]) {
    const s = setup({ meta });
    await assert.rejects(toPrepared(s), re);
    assert.equal(s.calls.downloads, 0);
    assert.equal(s.calls.writes.length, 0);
  }
});

test("corrupt stock download stops preparation", async () => {
  const s = setup({ corruptDownload: true });
  await assert.rejects(toPrepared(s), /stock firmware hash mismatch/);
});

test("updater modified by something else is detected", async () => {
  const s = setup();
  await toPrepared(s);
  await s.inst.arm();
  s.inst.disarm();
  s.page.Updater.prototype.performFirmwareUpgrade = async () => ({});
  await assert.rejects(s.inst.arm(), /modified by something else/);
});

test("verifyAfter reports exact differing fields against a backup file", async () => {
  const s = setup();
  await s.inst.checkKeyboard();
  const changed = [makeProfile(0, { a: b64("other lighting") }), ...makeConfig().slice(1)];
  const r = await s.inst.verifyAfter(serialiseBackup(changed));
  assert.equal(r.identical, false);
  assert.deepEqual(r.differences.map((d) => [d.profile, d.field]), [[1, "a"]]);
  const same = await s.inst.verifyAfter(serialiseBackup(makeConfig()));
  assert.equal(same.identical, true);
});

test("confirmation phrase includes model, version and colour", () => {
  assert.equal(confirmationPhrase({ firmware: "123" }, "#FF0000"), "FLASH WH80 V123 #FF0000");
});
