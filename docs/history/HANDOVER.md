> **Historical document.** This is the original engineering handover from the single successful
> experiment, kept for provenance. Paths and instructions in it predate the current layout: e.g. the
> manifest is now `patches/wh80-v123.json` (schema v2) and the v1 file lives in `reference/`.
> For current usage see the [README](../../README.md).

# Codex handover — NuPhy WH80 Caps Lock indicator firmware patch

## 1. Brief and current state

Develop a small, auditable open-source project for owners of the NuPhy WH80 who want to customise its hard-coded front light-bar Caps Lock indication. The original research found the exact RGB assignment in the V123 main-keyboard firmware. A six-byte binary delta changes bright cyan to red. The owner successfully installed that candidate using NuPhyIO's own website updater and reported that the desired change worked.

**This is a handover from a single successful hardware experiment, not a general-purpose, vendor-supported or production-tested firmware tool.** We did not establish a physical recovery procedure, exhaustively test the keyboard in all operating modes, or receive a post-flash configuration fingerprint. The verified pre-flash configuration exports and the user's personal fingerprint are deliberately not included.

### What is in this starter bundle

- `patches/wh80-v123-caps-red.json`: version-locked manifest with official firmware provenance, input/output checksums, offset, bytes and updater identity.
- `tools/patch_firmware.py`: working, standard-library-only offline CLI, dry-run by default, refuses mismatched images and overwrites. It does not access a keyboard.
- `reference/wh80_v123_installer.template.js`: the browser installer used in the successful experiment, with only the user-specific settings fingerprint redacted and a conspicuous template warning. It is **not** a turnkey installer until the backup workflow is generalised.
- `tests/test_patch.py`: unit tests using synthetic input.
- `tests/test_browser_reference.cjs`: mocked Web UI / updater tests with synthetic settings and a locally supplied official stock image.
- `README.md`, `.gitignore`: starting materials.

No stock or modified firmware binaries, manufacturer website bundle, real keyboard backups, macros, serial numbers, or screenshots should be committed.

## 2. Recommended project structure

Start with a single repo, e.g. `nuphy-wh80-caps-color`:

```text
README.md
LICENSE
CHANGELOG.md
SECURITY.md
patches/
  wh80-v123-caps-red.json
tools/
  patch_firmware.py
browser/
  src/
  dist/                  # generated, inspectable console helper, no bundled vendor code
docs/
  reverse-engineering.md
  configuration-format.md
  installation.md
  recovery.md
reference/
  wh80_v123_installer.template.js
tests/
  test_patch.py
  test_browser_reference.cjs
.github/workflows/
  ci.yml
.gitignore
```

Do not publish full patched firmware or vendor firmware. Distribute original code, small binary deltas, checksums and a manifest pointing to the manufacturer's downloads. Users obtain the exact stock file themselves. Consider an MIT licence for the project's original code only; do not purport to relicense NuPhy's firmware or JavaScript. Use a clear unofficial-project disclaimer and avoid implying NuPhy endorsement. Do not upload pre-existing local personal files, screenshots or backups.

First release: a reproducible offline patcher, documented experimental V123 console installer and explicit limitations. Publish as an alpha until independent hardware/recovery testing is complete. A browser extension or standalone WebHID flasher could be a later project; do not start there. Use transparent, static, locally reviewable scripts instead of fetching and executing mutable remote JavaScript.

## 3. Firmware provenance and scope

Keyboard: NuPhy WH80 Hall-effect keyboard. Main application firmware V123; the RF and USB receiver firmware are separate products and must not be touched.

| Item | Recorded value |
|---|---|
| Main firmware | 123, released 3 November 2026 |
| Official release metadata | https://drive.nuphy.io/api/nuphyIo/getLastFirmwareVersionsByType?businessId=1930159537674031106&type=1 |
| NuPhyIO business ID | 1930159537674031106 |
| Official stock archive | https://cdn.nuphy.io/image/2026/11/03/8240aecd64914fa39b951fd5c59cea65.zip |
| Archive member | WH80_V123_CS_0CCE999C_20261029.bin |
| Extracted image size | 141056 bytes |
| Stock SHA-256 | d11bbbf33ada74e1cd72644b9e9fd23022bf0685c11eb43f9135ca7ccc408970 |
| Full-red candidate SHA-256 | 6b6895791693d74320fdb02c0744afe022ad7acb09ae6d58012469fefaa2d789 |
| Application VID:PID | 19F5:A011 |
| Bootloader/upgrader VID:PID | 19F5:8A04 |
| NuPhyIO wired WH80 device type | 11 |
| RF firmware reported on the test keyboard | V134 (left untouched) |
| EEPROM erase metadata | e2Prom = "N", mapped to boolean false by NuPhyIO |

The release API returns a SHA-256 for the extracted .bin, not the entire ZIP. Always hash the extracted file and compare against the manifest, verify size and expected original bytes, then hash the candidate. The SHA-256 comparison is a content guard, not a proof of authenticated signing. Do not use "latest" unqualified: support exactly the known binary. URL metadata can change; a URL alone is insufficient.

### Exact binary patch

- Architecture: 32-bit RISC-V, with RVC and WCH XW compressed extensions. The analysis maps file offsets to virtual addresses using a base of `0x5000`.
- Target routine begins around virtual `0xF6EA`.
- Patch **file offset 0xA710** / analysis address **0xF710**.
- Instruction span: 10 bytes, six actual byte differences, no size changes.
- Before: `13 06 b0 0f 93 05 80 0e 3d 45`
- After:  `13 06 00 00 13 05 f0 0f 81 45`
- Original RGB: (15, 232, 251), #0FE8FB.
- New RGB: (255, 0, 0), #FF0000.

Original instruction sequence:

```asm
0xF710  addi a2, zero, 0xfb
0xF714  addi a1, zero, 0xe8
0xF718  c.li a0, 0xf
0xF71A  sb a4, -0x6e4(gp)   # unchanged
0xF71E  jal 0x1021a          # unchanged; disassembler may show relative +0xafc
```

Replacement:

```asm
0xF710  addi a2, zero, 0
0xF714  addi a0, zero, 255
0xF718  c.li a1, 0
```

The RISC-V calling convention puts RGB arguments in a0, a1, a2. The ordering of loads changes, not their semantics. The 10-byte replacement stays within the existing instruction span and preserves subsequent instruction addresses and the status-byte write. Static analysis found no branch targeting the interior of the patch.

Why this routine: two paths in the function near 0xF6EA mask the keyboard status byte with bit 0x02 (standard USB HID Caps Lock LED mask), converging on the assignment above. The call target 0x1021A takes the three arguments, loops 0x30 times (48 front-bar LEDs), and rearranges channels for LED output. The wiring conclusion was inferred from static analysis and then corroborated by the actual red-indicator observation. There is no change to key behaviour or the Caps Lock condition itself.

For a lower red intensity, the second instruction can encode addi a0, x0, R for R=0..255, using little-endian word `0x00000513 | (R << 20)`. Treat other brightness values as new, separately verified candidates; the full-red output above is the only hardware-tested colour. Arbitrary unrestricted RGB is NOT yet implemented: three general 32-bit immediate-load instructions would exceed the 10-byte slot. A generic colour solution needs careful instruction-size/encoding constraints or a newly verified code approach. Do not silently write over following instructions.

### Previous version cross-check (research only)

V122 stock image `WH80_V122_CS_E4EC12B4_20260902.bin`, SHA-256
`bbc094990620da77eb715feb1df00cf603529528e6dd4a71fdac5725e9a9222c`, 141056 bytes. Identical original instruction bytes at file offset `0xA636`. Applying the same 10-byte replacement offline gives SHA-256
`c2bb148f1a684a477f35da73467d863e0f224b596a0225048357cd14824924b5`, six differing bytes. This has **not** been hardware-tested. Do not enable V122 in a flashing release without a separate manifest, disassembly/branch review and hardware testing.

Analysis reproduction: obtain the exact official binary and disassemble with Capstone in RISC-V32 | RISCVC mode (or an appropriate RISC-V objdump), mapping offset zero to 0x5000. WCH XW compressed opcodes may not decode in stock tools; do not assume undecoded bytes are padding. For a new version, start by finding the original byte pattern, then confirm the surrounding Caps Lock mask, call target and control flow. A pattern match alone is not sufficient. A version-specific manifest, expected original SHA-256, expected old bytes and output hash must be established before enabling that version.

The CS-looking value in the filename was not established as a checksum algorithm. The V123 changed binary was accepted in the real flash; no independent claim is made about the bootloader's checksum or signature schemes.

## 4. Browser updater mechanism (implemented and observed working once)

NuPhyIO is a React/Webpack browser app using WebHID. The experiment did not make a separate USB flasher; it called the existing updater UI, allowed it to fetch and SHA-validate official stock, and wrapped the native upgrade routine to apply the separately SHA-validated six-byte delta immediately before erase/write/verify. The built-in configuration backup/restore flow was retained.

Website pinned during the experiment:
- origin: `https://drive.nuphy.io`
- bundle: `/static/js/main.b3fb29e0.js`
- downloaded bundle SHA-256: `581b8c87efbe63e0d577314d2729c3b50dde51e96ac19ba80becfa0e313cd1ff`
- Webpack runtime key: `window.webpackChunkNuPhyIO`
- acquire runtime module loader with an empty, uniquely named chunk:
  `window.webpackChunkNuPhyIO.push([[uniqueId], {}, r => { requireModule = r; }]);`
- module **24968** exports updater class as `f6`, wired WH80 enum as `ui.WH80` (=11), and other device helpers.
- module **39006** exports `po(deviceType)`, normalised latest-release metadata (including conversion of the string e2Prom flag to boolean).

Observed public/accessible keyboard API:
- `window.keyboardApi.getDeviceInfo()` — deviceType, vendorId, productId, productName.
- `await window.keyboardApi.getFirmwareInfo()` — success and version.
- `await window.keyboardApi.exportConfig()` — success, data.cfg, deviceName.
- `window.keyboardApi.enterIap()` — switches application into bootloader, called internally by the existing workflow; do not use during preparation.
- `window.keyboardApi.importConfig(configs, flags)` — used internally after update.

Updater implementation:
- `new Updater().downloadFirmware(type, versionInfo)`: downloads the ZIP, extracts the .bin, validates SHA-256; read-only.
- `Updater.prototype.performFirmwareUpgrade(type, bytes, progressCallback, eraseEEPROM)`: called after stock validation and bootloader discovery. The experiment wrapped this method, checked the exact device type, bootloader VID/PID, `this.rfFlag === 0`, and `eraseEEPROM === false`, recomputed and validated the stock and candidate SHAs, then invoked the unmodified original method with candidate bytes and false erase flag.
- Native method handled its own retries, erase, progress, writing, readback verification, finalisation, and result reporting.
- React provider discovered via the root DOM node's `__reactContainer$` fiber and traversing the **current** fiber tree. The unique provider's memoizedProps.value implements `loadFirmware`, `loadLatestVersionToBootDevice`, `updateMultipleFirmwaresToLatest`, and `setCurrentUpgrader`.
- Call `ctx.loadFirmware(11, {...meta, e2Prom:false}, keyboardApi, "WH80 V123 Caps Lock patch")` to open the native confirmation/export/start UI even when the installed version is already 123.
- The wrapper is one-shot and must abort on any unknown target, metadata, bytes, or cookie-cutter site changes. Refresh the page to remove it before ordinary stock updates. Do NOT refresh during firmware writes. User must explicitly enter the confirmation text, then click the official Start dialog. Use direct USB, a spare keyboard and a stable power connection.

The reference template is the tested mechanism with private settings hash replaced by a non-matching placeholder. It must fail closed as supplied. NuPhy may change Webpack IDs, API shapes, React internals or the firmware metadata. Exact bundle name, methods, protocol and hash checks must be re-reviewed on any changes. Consider additionally verifying the fetched website bundle's content hash in the final reusable installer. Do not try to defeat guards on an unknown version.

### Protocol research, if a future maintainer needs it

The minified updater module was statically inspected/deobfuscated (string lookup tables only). It uses WebHID and 64-byte frames:
- command 0x81 erase; length byte 7; non-RF erase settings use zero vendor/product fields and byte 6 set to 2 only when EEPROM erase requested, otherwise 0.
- 0x80 write and 0x82 verify; data length byte 1, 32-bit little-endian offset in bytes 2–5, payload from byte 6; original code uses 32- or 56-byte chunks depending on device feature.
- verifies per-frame return bytes 0 and 1 are zero.
- 0x83 finalise with [0x83,2,0,0], 0x84 success with [0x84,1,1,0].
- This is descriptive research, NOT a validated independent flasher specification. Prefer the native updater. RF/dongle targets have distinct flags and must not be touched.

## 5. Configuration preservation — important generalisation work

The original personal script hardcoded a SHA-256 of one verified configuration export. This worked for its owner, but is not reusable as-is. Do NOT replace the guard with an always-true check or ignore changed fields. Build a reusable local backup workflow.

Known export structure: array of three profile objects. Each object fields:
- `c`: Base64 of JSON object mapping every other field name to SHA-256 of its **UTF-8 encoded string** (not the decoded binary bytes).
- `f`: function/settings block (general settings).
- `k`: key matrix/keymaps.
- `r`: actuation / Rapid Trigger settings.
- `d`: dynamic keystroke data.
- `m`: mod/tap data.
- `t`: toggle data.
- `n`: mode name.
- `h`: macro data.
- `a`: custom lighting.
- `p`: device type stored as string ("11").
- `v`: Base64 version string ("123" decoded).

For the test device all three profiles contained these 11 hashed fields (33 individual integrity checks). The original canonical comparison was:

```js
const fields = "adfhkmnrt".split("");
const serialized = JSON.stringify(cfg.map(p => fields.map(k => p[k])));
const fingerprint = sha256Utf8(serialized);
```

Always separately validate `p` and `v`, all exact expected keys, profile count, base64/JSON parsing and per-field SHA-256 hashes. This canonical fingerprint excludes only the metadata/checksum wrapper fields that have their own checks. Do not upload backups or config data to a server.

Recommended reusable workflow:
1. Verify actual device type, expected wired VID/PID and live firmware.
2. Export twice, validate all checksums, compare canonical fingerprints, show differences by field without logging macros or raw private configuration.
3. Save a complete local JSON export. Let the user select the saved file back and validate that it is byte/semantic-identical to the current validated snapshot, ensuring a usable local recovery copy exists. Do not assume a download click proves file persistence.
4. Prepare the candidate via official download, independent old/new SHA check, delta bounds and count, no firmware writes. Show intended model, colour, version and EEPROM flag.
5. Store the selected reference fingerprint in memory for this session, not hardcoded in source or committed to git. Re-export and recheck at the moment the user arms the update. Cancel if anything changed; prompt to save a new backup instead.
6. Keep NuPhyIO's own export/restore path enabled, including its local snapshot. The official restore called importConfig with trigger, advancedKeys, keyMatrix, lightEffect, macroData, modeSettings, switchType all true. Be clear that absolute preservation of calibration, RF pairings and other non-exported device state is not proven.
7. After successful restart, re-export and independently compare with the pre-flash snapshot, rather than assume the manufacturer's successful-dialog message guarantees equivalent settings. Explain/report the exact changed fields if any. Test Caps Lock and other normal keys, then other modes.
8. Original testing found that one function-block payload byte and its checksum changed between exports, while all other fields stayed the same and consecutive exports were stable. A stale export also originally reported V114 even though the live keyboard was on V123. These discoveries motivated the strict fresh-backup guard. Do not hardcode personal fingerprints or blindly exclude the entire f block. Determine any volatile fields from reproducible tests before selectively normalising them.

## 6. Execution and verification commands

Run from the starter bundle root. Python 3.10+ and Node.js 20+ are sufficient; the offline patcher has no third-party dependencies.

```sh
python -m unittest discover -s tests -v
python tools/patch_firmware.py /path/to/WH80_V123_CS_0CCE999C_20261029.bin
# Only if a local candidate file is explicitly desired:
python tools/patch_firmware.py /path/to/WH80_V123_CS_0CCE999C_20261029.bin --output /path/to/WH80_V123_caps_red.bin
node --check reference/wh80_v123_installer.template.js
node tests/test_browser_reference.cjs /path/to/WH80_V123_CS_0CCE999C_20261029.bin
```

The patcher prints both SHA-256 values and six differing bytes; dry-run does not write anything. --output uses exclusive create so neither stock nor an existing candidate is overwritten. The Node test uses synthetic profiles and mocks the browser, native app and firmware write. It requires the actual stock image locally but does not touch hardware.

Tests performed on the handover bundle:
- Python five synthetic unit tests: pass.
- Python V123 verified offline patch dry-run: pass; exact expected full-red SHA.
- Node syntax check and synthetic backed mocked native UI, including cancellation, wrong USB ID/type, EEPROM flag, wrong website bundle, corrupt stock, corrupt or changed backup, and one-shot guard: pass.
- One actual V123 hardware installation using the equivalent pre-redaction template mechanism: owner reported desired indicator worked.
- Not yet tested: independent physical recovery and official stock rollback, broad hardware coverage, post-flash configuration hash, wireless paths, all key/mode/sleep/calibration behaviours. Do not misrepresent the result as a fully tested release.

## 7. Implementation instructions for Codex

Take this bundle as the source of truth, not the original chat or any personal configuration. Inspect the existing destination repo before modifying it. Do not install actual firmware automatically, commit private files, or publish to a remote without user instruction.

1. Initialise / adapt the repo using the proposed structure; write an honest README, attribution and licence for original code, and document technical evidence and exact supported version. Move/reference source where appropriate; preserve the verified manifest and binary delta.
2. Refactor the browser helper into small pure modules (manifest/patch, validateConfig/canonical fingerprint, local backup selection, updater adapter, UI/confirmations, post-check). Keep the offline Python patcher working; use a shared version manifest to prevent diverging constants. Generate a single inspectable, locally copyable JS release artifact; support Chrome/Edge on the official NuPhyIO site for now.
3. Implement the reusable configuration workflow above; remove all hardcoded personal fingerprints. The sample placeholder must never accidentally be used to proceed. Keep prep/read-only separate from arming; require deliberate confirmation after displaying backup status, device, stock and candidate hashes, and risks. No automatic firmware writes; no update when unexpected device, target flag, runtime structure, version, metadata, or candidate differs.
4. Preserve the native website's update and restore mechanics, not an independently reimplemented protocol. Pin the supported bundle and vendor metadata; avoid manipulating normal RF/dongle updates. Abort on script or API drift. Ensure a cancelled operation can safely disarm and does not leave a persistent updater modification. Preserve old/stock update behaviour only when explicitly and separately invoked from a clean session.
5. Implement offline unit tests with synthetic fixtures, no actual USB/network operations in CI. Add opt-in official-image integration test with hash verification, no firmware bundled. Cover all failures above plus no real backup, wrong checksum, profile count, wrong version, stale snapshot, invalid patch offsets, no overwrite, hash mismatch, repeated invocation, cancellation, metadata e2Prom flag, and updater lifecycle. Add GitHub Actions lint + test, no hardware flashing.
6. Provide a recovery checklist, not a false guarantee: verify independent bootloader entry and stock restoration on real hardware before claiming support. The test owner saw a physical button under Caps Lock; its recovery behaviour was assumed, not tested. Hardware ID 19F5:8A04 is known from NuPhy's catalogue and successful updater acquisition. Manufacturer help page describes physical reset buttons for some keyboards but does not establish the WH80-specific recovery sequence. Don't guess button timings, short PCB pads, or suggest undocumented factory reset procedures. Document clean-session return to the exact official stock image as a **planned/test-required** rollback route. If an update fails, stop and record the error rather than repeatedly flashing. Don't interrupt an active firmware write.
7. Release an initial, narrow V123 alpha only after tests pass and the actual install instructions are reviewed; include a compatibility matrix and explicit limitations. Do not promise arbitrary RGB or all firmware releases yet. Validate new variants individually. Ask the owner for a post-flash config export comparison and additional independent hardware feedback before upgrading the status.

Acceptance criteria for a reusable alpha:
- An owner without special knowledge of this chat can obtain stock from NuPhy, verify it, reproduce the six-byte patch and match candidate hash exactly.
- No copyrighted vendor binary or personal data appears in git or release assets.
- An owner can save/verify their **own** full configuration; a prior user's fingerprint is not needed.
- No firmware can be written by running preparation or unit tests; flashing needs an explicit confirmation and the correct wired bootloader target and exact image.
- Writes use native verified updater and the EEPROM erase flag is false; unexpected inputs fail closed.
- A clean, honest post-install and recovery procedure exists; documented results distinguish static analysis, mock tests and one observed real installation from unverified assumptions.
- Reproducible tests and a clear release/audit trail are present.

## 8. Useful upstream links

- NuPhyIO: https://drive.nuphy.io/
- Official update history: https://www.nuphy.io/en-US/firmwareUpdate
- Official keyboard manual: https://nuphy.com/pages/user-manual
- Official common questions: https://www.nuphy.io/en-US/commonProblem
- The V123 metadata and archive links above.

This is an unofficial interoperability project. Firmware updates are at the owner's risk; do not imply the physical recovery path or preservation of unexported settings is guaranteed.
