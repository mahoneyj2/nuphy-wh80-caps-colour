// Configuration export validation, fingerprinting, comparison and backup files.
// Mirrors tools/wh80caps/config.py. NEVER logs field contents (macros/keymaps).
import { check, fail, b64ToUtf8, sha256Utf8 } from "./util.js";

export const FIELD_NAMES = {
  a: "custom lighting", d: "dynamic keystrokes", f: "function / general settings", h: "macros",
  k: "key matrix / keymap", m: "mod-tap", n: "mode name", p: "device type",
  r: "actuation / rapid trigger", t: "toggle keys", v: "firmware version",
};

export function fingerprint(cfg, fields) {
  return sha256Utf8(JSON.stringify(cfg.map((p) => [...fields].map((k) => p[k]))));
}

export async function validateExport(cfg, cfgManifest, firmware) {
  const checked = cfgManifest.checked_fields;
  const expectedKeys = [...checked, "c"].sort().join("");
  check(Array.isArray(cfg) && cfg.length === cfgManifest.profiles, "expected " + cfgManifest.profiles + " configuration profiles");
  let checks = 0;
  for (let i = 0; i < cfg.length; i++) {
    const p = cfg[i], n = "profile " + (i + 1);
    check(p && typeof p === "object" && !Array.isArray(p), n + ": not an object");
    check(Object.keys(p).sort().join("") === expectedKeys, n + ": unexpected field set");
    check(Object.values(p).every((v) => typeof v === "string"), n + ": non-string field");
    check(p.p === cfgManifest.device_type_string, n + ": unexpected device type");
    check(b64ToUtf8(p.v, n + " version") === String(firmware), n + ": export is not from firmware V" + firmware + " (stale export?)");
    let sums;
    try {
      sums = JSON.parse(b64ToUtf8(p.c, n + " checksum block"));
    } catch (e) {
      if (e && e.name === "WH80Error") throw e;
      fail(n + ": checksum block is not JSON");
    }
    check(sums && typeof sums === "object" && Object.keys(sums).sort().join("") === [...checked].sort().join(""),
      n + ": unexpected checksum keys");
    for (const k of checked) {
      check((await sha256Utf8(p[k])) === sums[k], n + ": checksum failed for field '" + k + "' (" + (FIELD_NAMES[k] || "?") + ")");
      checks++;
    }
  }
  return { profiles: cfg.length, integrityChecks: checks, fingerprint: await fingerprint(cfg, cfgManifest.fingerprint_fields) };
}

// [{profile, field, name}] for every differing field; never the contents.
export function diffExports(a, b, fields) {
  const out = [];
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) for (const k of fields) if (a[i][k] !== b[i][k]) out.push({ profile: i + 1, field: k, name: FIELD_NAMES[k] || "?" });
  if (a.length !== b.length) out.push({ profile: 0, field: "#profiles", name: "profile count" });
  return out;
}

export function describeDiff(diffs) {
  return diffs.map((d) => (d.profile ? "profile " + d.profile + " '" + d.field + "' (" + d.name + ")" : d.name)).join(", ");
}

// Backups are written in NuPhyIO's own export format (a bare profile array),
// so NuPhyIO's normal "import" can restore them.
export function serialiseBackup(cfg) {
  return JSON.stringify(cfg);
}

export function parseBackupText(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    fail("backup file is not valid JSON");
  }
  if (data && !Array.isArray(data) && data.data && Array.isArray(data.data.cfg)) data = data.data.cfg;
  return data;
}

export function backupFileName(firmware, fp, date = new Date()) {
  const d = date.toISOString().slice(0, 10);
  return "WH80_V" + firmware + "_backup_" + d + "_" + fp.slice(0, 8) + ".json";
}
