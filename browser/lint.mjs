#!/usr/bin/env node
// Repository lint: JS syntax, forbidden code patterns, and publishing hygiene
// (no firmware, archives, images, email, config exports or email addresses).
import { execFileSync } from "node:child_process";
import { readFileSync, statSync, readdirSync } from "node:fs";
import { join, relative, resolve, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const problems = [];
const bad = (file, msg) => problems.push(relative(root, file).replace(/\\/g, "/") + ": " + msg);

function listFiles() {
  try {
    const out = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" });
    return out.split("\0").filter(Boolean).map((f) => join(root, f));
  } catch {
    const out = [];
    const walk = (d) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if ([".git", "node_modules", "firmware", "__pycache__"].includes(e.name)) continue;
        const p = join(d, e.name);
        e.isDirectory() ? walk(p) : out.push(p);
      }
    };
    walk(root);
    return out;
  }
}

const files = listFiles().filter((f) => { try { return statSync(f).isFile(); } catch { return false; } });
const FORBIDDEN_EXT = new Set([".bin", ".hex", ".zip", ".elf", ".uf2", ".msg", ".eml", ".pst", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".pcap", ".pcapng"]);
const TEXT_EXT = new Set([".js", ".mjs", ".cjs", ".py", ".json", ".md", ".yml", ".yaml", ".txt", ".toml", ".sha256", ""]);
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const EMAIL_ALLOW = new Set(["noreply@anthropic.com"]);

for (const f of files) {
  const ext = extname(f).toLowerCase();
  if (FORBIDDEN_EXT.has(ext)) bad(f, "binary/firmware/image/email file must not be committed");
  if (statSync(f).size > 512 * 1024) bad(f, "file larger than 512 KiB");
  if (!TEXT_EXT.has(ext)) continue;
  const text = readFileSync(f, "utf8");
  for (const m of text.match(EMAIL) || []) if (!EMAIL_ALLOW.has(m.toLowerCase())) bad(f, "contains an email address (" + m.replace(/^(.).*@/, "$1***@") + ")");
  if (ext === ".json") {
    let data;
    try { data = JSON.parse(text); } catch (e) { bad(f, "invalid JSON"); continue; }
    const looksLikeProfile = (p) => p && typeof p === "object" && ["c", "f", "k", "h", "p", "v"].every((k) => typeof p[k] === "string");
    const profiles = Array.isArray(data) ? data : Array.isArray(data && data.cfg) ? data.cfg : [data];
    if (profiles.some(looksLikeProfile)) {
      const synthetic = profiles.every((p) => !looksLikeProfile(p) ||
        ["a", "d", "f", "h", "k", "m", "n", "r", "t"].every((k) => Buffer.from(p[k], "base64").toString("utf8").startsWith("synthetic-profile-")));
      if (!synthetic) bad(f, "looks like a real NuPhyIO configuration export");
    }
  }
  if (/\.(m|c)?js$/.test(ext)) {
    try { execFileSync(process.execPath, ["--check", f], { stdio: "pipe" }); }
    catch (e) { bad(f, "syntax error: " + String(e.stderr).split("\n").slice(0, 3).join(" ")); }
    if (/[ \t]+$/m.test(text)) bad(f, "trailing whitespace");
  }
}

// Installer source: forbid dynamic code and HTML injection; restrict network access.
for (const f of files.filter((f) => /browser[\\/]src[\\/].+\.js$/.test(f))) {
  const text = readFileSync(f, "utf8");
  for (const [re, msg] of [[/\beval\s*\(/, "eval"], [/new\s+Function\s*\(/, "new Function"], [/\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML/, "HTML injection"],
    [/document\.write/, "document.write"], [/\bimport\s*\(/, "dynamic import"], [/XMLHttpRequest|WebSocket|sendBeacon/, "network API"]]) {
    if (re.test(text)) bad(f, "forbidden: " + msg);
  }
  if (/\bfetch\s*\(/.test(text) && !/(nuphy|main)\.js$/.test(f)) bad(f, "fetch only allowed in nuphy.js/main.js");
  if (/console\.(log|info|warn|error)\([^)]*\bcfg\b/.test(text)) bad(f, "never log configuration data");
}

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`\n${problems.length} problem(s).`);
  process.exit(1);
}
console.log(`lint ok: ${files.length} files checked`);
