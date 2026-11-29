# Adding a firmware version

Every supported image needs its own reviewed manifest. **Finding the same byte pattern is not
enough.** NuPhy can change surrounding code, the website or the updater at any time.

## 1. Obtain and pin the official image

- Get the URL from NuPhy's release metadata API (see the V123 manifest's `stock.metadata_url`).
- Extract the `.bin`, and record its exact name, size and SHA-256. The API's `sha256` is for the
  `.bin`, not the ZIP. Never commit the image.

## 2. Locate the candidate slot

Search for the stock colour load, then note every offset:

```sh
python -c "import sys;d=open(sys.argv[1],'rb').read();p=bytes.fromhex('1306b00f9305800e3d45');print([hex(i) for i in range(len(d)) if d.startswith(p,i)])" <new.bin>
```

If the instructions were re-ordered or the stock colour changed, use a disassembler instead,
e.g. Capstone in RISC-V32 + RVC mode with base `0x5000`. Look for the call to the front-bar
routine.

## 3. Draft a research manifest and analyse

Copy `patches/research/wh80-v122.json` to `patches/research/wh80-vNNN.json`. Fill in `stock`
and `slot`, and set `flash_enabled: false`. Then disassemble around the slot and run the
branch sweep:

```sh
python tools/patch_firmware.py inspect <new.bin> --context 96
```

**Confirm by reading the code**, not just by pattern:

- [ ] the pattern occurs exactly once;
- [ ] the enclosing routine tests the HID Caps Lock bit (`& 0x02`) and reaches the slot only on
      that path;
- [ ] the slot loads `a0`/`a1`/`a2` immediately before a call to the front-bar routine;
- [ ] the callee loops over the front-bar LED count and uses the arguments as R/G/B;
- [ ] no direct branch/jump targets the slot's interior (`inspect` prints this);
- [ ] the slot is followed by unchanged instructions; the length stays the same.

## 4. Record the red preset

With `"presets": []` in the research manifest, run the command below. Then add a `red` preset
with the printed slot bytes and candidate SHA-256, and `hardware_tested: false`:

```sh
python tools/patch_firmware.py patch <new.bin> --research --colour red
```

Run `python -m unittest discover -s tests`. `tests/test_manifest.py` validates every manifest's
structure and internal consistency (the slot decodes to `original_rgb`, presets decode to their
`rgb`, changed-byte counts, bounds).

## 5. Review the NuPhyIO website

Flashing goes through NuPhyIO, so for a flash-enabled manifest also pin and check:

- the main bundle path and SHA-256 (download it and hash it; don't commit it);
- the Webpack chunk global, and the updater/metadata module IDs and export names;
- that `downloadFirmware` still validates SHA-256, and `performFirmwareUpgrade(type, bytes,
  progress, eraseEEPROM)` still has the same meaning;
- that the React update context still exposes `loadFirmware` etc.;
- that the metadata's `e2Prom` is `"N"` and normalises to `false`.

If anything differs, update `browser/src/nuphy.js` with new tests, then review it again.

## 6. Hardware test, then enable

- Install the `red` preset on real hardware, following [installation.md](installation.md).
  Record the result, the post-flash settings comparison, and normal key, mode and wireless checks.
- Only then move the manifest to `patches/`, set `flash_enabled: true` and
  `"hardware_tested": true` on the tested preset, and update `status`. Add the image hash to the
  opt-in integration notes, and update the README compatibility table and CHANGELOG.
- Run `node browser/build.mjs` and commit the regenerated `browser/dist`.

If NuPhyIO serves only the latest release, it makes sense to enable at most the current
version. The build embeds every flash-enabled manifest, and the installer selects one by the
keyboard's reported firmware version.
