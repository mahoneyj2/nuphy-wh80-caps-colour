// Small shared helpers. Pure; uses only Web Crypto / TextEncoder / atob.

export class WH80Error extends Error {
  constructor(message) {
    super("WH80: " + message);
    this.name = "WH80Error";
  }
}

export function fail(message) {
  throw new WH80Error(message);
}

export function check(ok, message) {
  if (!ok) fail(message);
}

export function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function hexToBytes(hex) {
  check(typeof hex === "string" && /^(?:[0-9a-f]{2})*$/.test(hex), "bad hex string");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export async function sha256Hex(bytes) {
  return bytesToHex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}

export function sha256Utf8(text) {
  return sha256Hex(new TextEncoder().encode(text));
}

export function b64ToUtf8(s, what) {
  let bin;
  try {
    bin = atob(s);
  } catch (e) {
    fail(what + ": invalid base64");
  }
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (e) {
    fail(what + ": not UTF-8");
  }
}

export function countDiff(a, b) {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
  return n;
}
