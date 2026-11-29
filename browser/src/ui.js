// Step-by-step overlay panel shown on the NuPhyIO page. Thin layer over the
// installer; all safety checks live in installer.js / nuphy.js / patch.js.
import { parseColour, representable, nearestRepresentable, toHexColour } from "./colour.js";

const CSS = `
:host { all: initial; }
[hidden] { display: none !important; }
.panel { position: fixed; right: 16px; bottom: 16px; width: 400px; max-width: calc(100vw - 32px);
  max-height: calc(100vh - 32px); overflow: auto; z-index: 2147483647; box-sizing: border-box;
  font: 13px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: #e8e8ea; background: #18181b;
  border: 1px solid #3f3f46; border-radius: 12px; box-shadow: 0 12px 40px rgba(0,0,0,.45); }
.head { display: flex; align-items: center; gap: 8px; padding: 12px 14px; border-bottom: 1px solid #27272a;
  position: sticky; top: 0; background: #18181b; }
.head b { flex: 1; font-size: 14px; }
.tag { font-size: 11px; padding: 2px 6px; border-radius: 6px; background: #7c2d12; color: #fed7aa; }
.x { all: unset; cursor: pointer; padding: 2px 6px; border-radius: 6px; color: #a1a1aa; }
.x:hover { background: #27272a; color: #fff; }
.body { padding: 12px 14px 14px; display: grid; gap: 10px; }
.warn { background: #451a03; border: 1px solid #92400e; color: #fde68a; border-radius: 8px; padding: 8px 10px; font-size: 12px; }
.step { border: 1px solid #27272a; border-radius: 10px; padding: 10px; display: grid; gap: 8px; }
.step.done { border-color: #166534; }
.step.off { opacity: .5; }
.st { display: flex; align-items: center; gap: 8px; font-weight: 600; }
.num { width: 20px; height: 20px; border-radius: 50%; display: inline-grid; place-items: center; font-size: 11px;
  background: #27272a; color: #d4d4d8; flex: none; }
.done .num { background: #166534; color: #dcfce7; }
.row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
button.b { all: unset; cursor: pointer; padding: 6px 10px; border-radius: 8px; background: #3f3f46; color: #fafafa; font-weight: 600; }
button.b:hover:not([disabled]) { background: #52525b; }
button.b[disabled] { cursor: not-allowed; opacity: .45; }
button.danger { background: #b91c1c; }
button.danger:hover:not([disabled]) { background: #dc2626; }
button.chip { padding: 4px 8px; font-weight: 500; font-size: 12px; }
.hint { color: #a1a1aa; font-size: 12px; }
.ok { color: #86efac; } .bad { color: #fca5a5; } .mid { color: #fcd34d; }
input[type=text] { all: unset; box-sizing: border-box; width: 110px; padding: 5px 8px; border-radius: 8px;
  background: #09090b; border: 1px solid #3f3f46; font: 12px ui-monospace, monospace; }
input[type=color] { width: 40px; height: 30px; padding: 0; border: none; background: none; cursor: pointer; }
.sw { width: 100%; height: 10px; border-radius: 5px; border: 1px solid #3f3f46; }
pre { margin: 0; white-space: pre-wrap; word-break: break-all; font: 11px/1.4 ui-monospace, monospace; color: #d4d4d8;
  background: #09090b; border-radius: 8px; padding: 8px; max-height: 160px; overflow: auto; }
`;

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}

export function mountUI(installer, { title, onClose }) {
  const host = h("div", { id: "wh80-caps-colour-panel" });
  const root = host.attachShadow({ mode: "open" });
  root.append(h("style", {}, CSS));
  const logBox = h("pre", {}, "Loaded. No firmware has been written.\n");
  const say = (msg, cls) => { logBox.append((cls ? "[" + cls + "] " : "") + msg + "\n"); logBox.scrollTop = 1e9; };
  let busy = false;

  const run = (fn) => async () => {
    if (busy) return;
    busy = true; render();
    try { await fn(); } catch (e) { say(e && e.message ? e.message : String(e), "stop"); }
    busy = false; render();
  };

  const filePicker = (cb) => {
    const input = h("input", { type: "file", accept: ".json,application/json" });
    input.addEventListener("change", run(async () => { const f = input.files && input.files[0]; if (f) await cb(await f.text()); }));
    input.click();
  };

  // Step widgets
  const s1 = h("div", { class: "hint" }, "Plug the WH80 in by USB cable, switch it to wired mode and connect it on this page.");
  const b1 = h("button", { class: "b", onclick: run(async () => {
    const r = await installer.checkKeyboard();
    s1.textContent = "WH80 firmware V" + r.firmware + " - " + r.status;
    setPresets(r.presets);
  }) }, "Check keyboard");

  const s2 = h("div", { class: "hint" }, "Downloads your current settings (all 3 profiles) in NuPhyIO's own format.");
  const b2 = h("button", { class: "b", onclick: run(async () => {
    const r = await installer.createBackup();
    s2.textContent = "Saved " + r.fileName + " (" + r.integrityChecks + " checksums OK). Check it is in your Downloads folder.";
  }) }, "Save backup file");

  const s3 = h("div", { class: "hint" }, "Select the file you just saved (or an existing NuPhyIO export). It must match the keyboard exactly.");
  const b3 = h("button", { class: "b", onclick: () => filePicker(async (text) => {
    const r = await installer.verifyBackupFile(text);
    s3.textContent = "Backup verified: " + r.integrityChecks + " checksums OK, identical to keyboard. Fingerprint " + r.fingerprint.slice(0, 16) + "...";
  }) }, "Select backup file...");

  const picker = h("input", { type: "color", value: "#ff0000" });
  const text = h("input", { type: "text", value: "#FF0000", spellcheck: "false" });
  const swatch = h("div", { class: "sw" });
  const fitNote = h("div", { class: "hint" });
  const nearestBtn = h("button", { class: "b chip" }, "Use nearest");
  const presetRow = h("div", { class: "row" });
  let pending = [255, 0, 0];
  const updateColour = (val, from) => {
    try { pending = parseColour(val); } catch (e) { fitNote.className = "hint bad"; fitNote.textContent = "Not a colour. Use #RRGGBB."; nearestBtn.hidden = true; return; }
    const hex = toHexColour(pending);
    if (from !== "text") text.value = hex;
    if (from !== "picker") picker.value = hex.toLowerCase();
    swatch.style.background = hex;
    const known = lastPresets.length > 0;
    const tested = lastPresets.some((p) => p.rgb === hex && p.hardwareTested);
    if (representable(pending)) {
      fitNote.className = "hint " + (!known ? "" : tested ? "ok" : "mid");
      fitNote.textContent = hex + (!known ? " fits. Check the keyboard to see which colours are hardware-tested."
        : tested ? " fits - hardware-tested preset." : " fits - but this colour has NOT been tested on a real keyboard yet.");
      nearestBtn.hidden = true;
    } else {
      const near = toHexColour(nearestRepresentable(pending));
      fitNote.className = "hint bad";
      fitNote.textContent = hex + " cannot fit in the firmware's 10-byte slot (needs one channel at 0-31, or two equal channels). Nearest: " + near;
      nearestBtn.hidden = false;
      nearestBtn.onclick = () => updateColour(near);
    }
    render();
  };
  picker.addEventListener("input", () => updateColour(picker.value, "picker"));
  text.addEventListener("input", () => updateColour(text.value, "text"));
  let lastPresets = [];

  const s4 = h("div", { class: "hint" }, "Read-only: NuPhy's updater downloads and hash-checks the official firmware; the patch is built in memory.");
  const b4 = h("button", { class: "b", onclick: run(async () => {
    installer.setColour(pending);
    const r = await installer.prepare();
    s4.replaceChildren(h("pre", {}, [
      "Colour     " + r.colour + (r.hardwareTested ? "  (hardware-tested)" : "  (UNTESTED colour)"),
      "Stock      " + r.stockSha, "Candidate  " + r.candidateSha,
      "Changed    " + r.changedBytes + " bytes; EEPROM erase: no", "Slot       " + r.slot.join("; "),
    ].join("\n")));
  }) }, "Prepare");

  const b5 = h("button", { class: "b danger", onclick: run(async () => { await installer.arm(); }) }, "Arm & open NuPhy update dialog");
  const b5d = h("button", { class: "b", onclick: () => { const r = installer.disarm(); say(r.message || (r.armed ? "Still armed." : "Not armed.")); render(); } }, "Disarm");

  const s6 = h("div", { class: "hint" }, "After the update finishes and the keyboard reconnects: compare settings, then test Caps Lock and normal typing.");
  const b6 = h("button", { class: "b", onclick: run(async () => {
    const r = await installer.verifyAfter();
    s6.textContent = r.identical ? "All exported settings match your backup." : "Differences: " + r.differences.map((d) => "profile " + d.profile + " " + d.name).join(", ");
  }) }, "Compare with this session's backup");
  const b6f = h("button", { class: "b", onclick: () => filePicker(async (t) => {
    const r = await installer.verifyAfter(t);
    s6.textContent = r.identical ? "All exported settings match the selected backup." : "Differences: " + r.differences.map((d) => "profile " + d.profile + " " + d.name).join(", ");
  }) }, "Compare with a backup file...");

  const step = (n, label, ...kids) => h("div", { class: "step" }, h("div", { class: "st" }, h("span", { class: "num" }, n), label), ...kids);
  const st1 = step(1, "Check keyboard", s1, h("div", { class: "row" }, b1));
  const st2 = step(2, "Back up settings", s2, h("div", { class: "row" }, b2));
  const st3 = step(3, "Prove the backup was saved", s3, h("div", { class: "row" }, b3));
  const st4 = step(4, "Choose Caps Lock colour", h("div", { class: "row" }, picker, text, nearestBtn), swatch, fitNote, presetRow, s4, h("div", { class: "row" }, b4));
  const st5 = step(5, "Install (uses NuPhy's own updater)", h("div", { class: "hint" },
    "You will be asked to type a confirmation phrase. Then NuPhy's normal dialog opens: it backs up and restores settings itself. Click its Start button to flash."),
  h("div", { class: "row" }, b5, b5d));
  const st6 = step(6, "After the update", s6, h("div", { class: "row" }, b6, b6f));

  const panel = h("div", { class: "panel" },
    h("div", { class: "head" }, h("b", {}, title), h("span", { class: "tag" }, "UNOFFICIAL ALPHA"),
      h("button", { class: "x", title: "Close panel (does not disarm)", onclick: () => { host.remove(); onClose && onClose(); } }, "x")),
    h("div", { class: "body" },
      h("div", { class: "warn" }, "Unofficial, experimental firmware modification. Not affiliated with or endorsed by NuPhy. " +
        "It may make your keyboard unusable and may affect your warranty. Recovery is not proven. Use at your own risk."),
      st1, st2, st3, st4, st5, st6, h("div", { class: "hint" }, "Log"), logBox));
  root.append(panel);

  function render() {
    const s = installer.status();
    const set = (el, on) => { el.disabled = busy || !on; };
    set(b1, !s.armed && !s.used);
    set(b2, s.keyboardChecked && !s.armed && !s.used);
    set(b3, s.keyboardChecked && !s.armed && !s.used);
    set(b4, s.backupVerified && !s.armed && !s.used && representable(pending));
    set(b5, s.prepared && !s.armed && !s.used);
    set(b5d, s.armed && !s.used);
    set(b6, s.keyboardChecked && s.backupVerified && (!s.armed || s.used));
    set(b6f, !s.armed || s.used);
    st1.classList.toggle("done", s.keyboardChecked);
    st2.classList.toggle("done", s.backupSaved || s.backupVerified);
    st3.classList.toggle("done", s.backupVerified);
    st4.classList.toggle("done", s.prepared);
    st5.classList.toggle("done", s.used);
    for (const [el, on] of [[st2, s.keyboardChecked], [st3, s.keyboardChecked], [st4, s.backupVerified], [st5, s.prepared]]) el.classList.toggle("off", !on);
    picker.disabled = text.disabled = s.armed || s.used;
  }

  function setPresets(presets) {
    lastPresets = presets;
    presetRow.replaceChildren(...presets.map((p) => h("button", { class: "b chip", onclick: () => updateColour(p.rgb) },
      p.name + " " + p.rgb + (p.hardwareTested ? " (tested)" : ""))));
    updateColour(text.value);
  }

  document.body.append(host);
  updateColour("#FF0000");
  render();
  // Keep buttons in sync if the console API (window.wh80Caps) is used alongside the panel,
  // or the installer disarms itself on timeout.
  const timer = setInterval(() => { if (!host.isConnected) clearInterval(timer); else if (!busy) render(); }, 1000);
  return { say, render, host };
}
