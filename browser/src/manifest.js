// Runtime sanity checks for embedded manifests (the full schema is validated
// by tools/wh80caps/manifest.py in CI). Fails closed.
import { check, hexToBytes } from "./util.js";
import { simulateSlot } from "./riscv.js";

const HEX64 = /^[0-9a-f]{64}$/;
const OFFICIAL_ORIGIN = "https://drive.nuphy.io";

export function rgbFromHex(text) {
  check(/^#[0-9A-F]{6}$/.test(text), "bad manifest RGB " + text);
  return [1, 3, 5].map((i) => parseInt(text.slice(i, i + 2), 16));
}

export function checkManifest(m, { allowTestOrigin = false } = {}) {
  check(m && m.schema_version === 2 && m.flash_enabled === true, "manifest not flash-enabled");
  check(/^\d+$/.test(m.firmware), "manifest firmware");
  check(HEX64.test(m.stock.sha256) && Number.isInteger(m.stock.size_bytes), "manifest stock pins");
  check(typeof m.stock.archive_url === "string" && m.stock.archive_url.startsWith("https://"), "manifest archive_url");
  const s = m.slot;
  check(Number.isInteger(s.file_offset) && s.file_offset >= 0 && s.length_bytes > 0 &&
    s.file_offset + s.length_bytes <= m.stock.size_bytes, "manifest slot bounds");
  const before = hexToBytes(s.before_hex);
  check(before.length === s.length_bytes, "manifest slot length");
  check(simulateSlot(before).every((v, i) => v === rgbFromHex(s.original_rgb)[i]), "manifest original colour");
  for (const p of m.presets) {
    const after = hexToBytes(p.after_hex);
    check(after.length === s.length_bytes && HEX64.test(p.patched_sha256), "manifest preset " + p.name);
    check(simulateSlot(after).every((v, i) => v === rgbFromHex(p.rgb)[i]), "manifest preset colour " + p.name);
  }
  check(m.presets.some((p) => p.hardware_tested === true), "manifest has no hardware-tested preset");
  const u = m.updater;
  check(u && (u.origin === OFFICIAL_ORIGIN || allowTestOrigin), "manifest origin must be " + OFFICIAL_ORIGIN);
  check(typeof u.bundle === "string" && HEX64.test(u.bundle_sha256), "manifest bundle pins");
  check(u.normalized_e2prom === false, "manifest must not request EEPROM erase");
  check(m.config && m.config.profiles > 0, "manifest config");
  return m;
}

export function selectManifest(manifests, firmwareVersion) {
  const found = manifests.filter((m) => m.firmware === String(firmwareVersion));
  check(found.length === 1, "firmware V" + firmwareVersion + " is not supported by this build (supported: " +
    manifests.map((m) => "V" + m.firmware).join(", ") + ")");
  return found[0];
}
