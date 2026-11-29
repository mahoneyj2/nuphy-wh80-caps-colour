// Entry point for the generated single-file installer. MANIFESTS and
// BUILD_INFO are injected by browser/build.mjs from patches/*.json.
/* global MANIFESTS, BUILD_INFO */
import { check } from "./util.js";
import { checkManifest } from "./manifest.js";
import { createNuPhyAdapter } from "./nuphy.js";
import { createInstaller } from "./installer.js";
import { mountUI } from "./ui.js";

function start() {
  check(!window.wh80Caps, "installer already loaded; reload the page to start again");
  const manifests = MANIFESTS.map((m) => checkManifest(m, { allowTestOrigin: BUILD_INFO.test === true }));
  check(manifests.some((m) => location.origin === m.updater.origin),
    "open the official NuPhyIO page (" + manifests[0].updater.origin + ") and run this there");
  let ui = null;
  const hooks = {
    log: (m) => { console.log("WH80: " + m); if (ui) ui.say(m); },
    saveFile: (name, text) => {
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    },
    confirmPhrase: (message, phrase) => Promise.resolve(window.prompt(message, "")),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (t) => window.clearTimeout(t),
  };
  const installer = createInstaller({
    win: window, manifests, hooks,
    createAdapter: (m) => createNuPhyAdapter({ win: window, doc: document, loc: location, fetchFn: (u, o) => fetch(u, o) }, m),
  });
  const api = Object.freeze(Object.assign({ build: BUILD_INFO }, installer));
  Object.defineProperty(window, "wh80Caps", { value: api, writable: false, configurable: false });
  if (!window.WH80_CAPS_NO_UI) ui = mountUI(installer, { title: "WH80 Caps Lock colour " + BUILD_INFO.version });
  console.log("WH80 Caps Lock colour " + BUILD_INFO.version + " loaded. No firmware written. " +
    (ui ? "Use the panel at the bottom right." : "Console API: wh80Caps.checkKeyboard(), ..."));
}

start();
