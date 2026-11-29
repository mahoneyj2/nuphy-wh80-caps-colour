import { test } from "node:test";
import assert from "node:assert/strict";
import { validateExport, diffExports, parseBackupText, serialiseBackup, fingerprint, backupFileName } from "../src/config.js";
import { realManifest, makeConfig, makeProfile, configVectors, b64 } from "./fixtures.js";

const C = realManifest.config;

test("synthetic export validates: 3 profiles, 33 checks; fingerprint matches Python", async () => {
  const cfg = makeConfig();
  assert.deepEqual(cfg, configVectors.cfg, "JS and Python fixtures must be identical");
  const r = await validateExport(cfg, C, "123");
  assert.equal(r.profiles, 3);
  assert.equal(r.integrityChecks, 33);
  assert.equal(r.fingerprint, configVectors.fingerprint);
  assert.equal(await fingerprint(cfg, C.fingerprint_fields), configVectors.fingerprint);
});

test("rejects wrong profile count", async () => {
  await assert.rejects(validateExport(makeConfig(2), C, "123"), /3 configuration profiles/);
  await assert.rejects(validateExport(makeConfig(4), C, "123"), /3 configuration profiles/);
  await assert.rejects(validateExport({}, C, "123"), /3 configuration profiles/);
});

test("rejects stale export from another firmware version", async () => {
  await assert.rejects(validateExport(makeConfig(3, { version: "114" }), C, "123"), /stale export/);
});

test("rejects wrong device type", async () => {
  await assert.rejects(validateExport(makeConfig(3, { type: "12" }), C, "123"), /device type/);
});

test("rejects tampered field (checksum)", async () => {
  const cfg = makeConfig(); cfg[1].h = b64("tampered macro");
  await assert.rejects(validateExport(cfg, C, "123"), /profile 2: checksum failed for field 'h'/);
});

test("rejects extra/missing keys and non-strings", async () => {
  let cfg = makeConfig(); cfg[0].x = "1";
  await assert.rejects(validateExport(cfg, C, "123"), /unexpected field set/);
  cfg = makeConfig(); delete cfg[2].a;
  await assert.rejects(validateExport(cfg, C, "123"), /unexpected field set/);
  cfg = makeConfig(); cfg[0].f = 5;
  await assert.rejects(validateExport(cfg, C, "123"), /non-string/);
});

test("rejects bad checksum block", async () => {
  let cfg = makeConfig(); cfg[0].c = "!!!not base64!!!";
  await assert.rejects(validateExport(cfg, C, "123"), /invalid base64/);
  cfg = makeConfig(); cfg[0].c = b64("not json");
  await assert.rejects(validateExport(cfg, C, "123"), /not JSON/);
  cfg = makeConfig(); cfg[0].c = b64(JSON.stringify({ a: "x" }));
  await assert.rejects(validateExport(cfg, C, "123"), /checksum keys/);
});

test("diff reports profile + field letters only", () => {
  const a = makeConfig(), b = makeConfig();
  b[0] = makeProfile(0, { f: b64("changed") });
  const d = diffExports(a, b, C.checked_fields);
  assert.deepEqual(d.map((x) => [x.profile, x.field]), [[1, "f"]]);
  assert.ok(!JSON.stringify(d).includes("changed"), "diff must not leak contents");
  assert.deepEqual(diffExports(a, a, C.checked_fields), []);
});

test("backup files are NuPhyIO's own format and round-trip", () => {
  const cfg = makeConfig();
  const text = serialiseBackup(cfg);
  assert.ok(text.startsWith("[{"));
  assert.deepEqual(parseBackupText(text), cfg);
  assert.deepEqual(parseBackupText(JSON.stringify({ success: true, data: { cfg } })), cfg);
  assert.throws(() => parseBackupText("{oops"), /not valid JSON/);
  assert.match(backupFileName("123", "abcdef0123456789", new Date("2026-11-29T00:00:00Z")), /^WH80_V123_backup_2026-11-29_abcdef01\.json$/);
});
