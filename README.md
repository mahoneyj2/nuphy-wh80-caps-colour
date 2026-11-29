# NuPhy WH80 Caps Lock colour

Change the colour of the **front light bar's Caps Lock indicator** on the NuPhy WH80 keyboard.
Stock firmware hard-codes it to a very bright cyan (`#0FE8FB`) and offers no setting for it.

> [!WARNING]
> **Unofficial, experimental, alpha.** This modifies your keyboard's firmware. It is **not
> affiliated with, endorsed by or supported by NuPhy**. It can make your keyboard unusable,
> and a physical recovery procedure has **not** been proven. It may affect your warranty.
> The software is provided **as is, without warranty of any kind**, and you use it **entirely
> at your own risk**. See [DISCLAIMER.md](DISCLAIMER.md).

## Status

| Keyboard | Main firmware | Status | Colours |
|---|---|---|---|
| NuPhy WH80 (wired) | **V123** (3 Nov 2026) | **alpha**: one user-reported successful install | `#FF0000` hardware-tested; other colours generated, **untested** |
| NuPhy WH80 | V122 | research only, **not flashable** | – |
| Any other model or version | – | **not supported**; the tools refuse | – |

Only the main keyboard firmware is changed. The RF module and the 2.4 GHz receiver are never
touched. What is and isn't verified is listed in [Evidence and limitations](#evidence-and-limitations).

## How it works, in one paragraph

In the official V123 image, three instructions (10 bytes at file offset `0xA710`) load the RGB
value `(15, 232, 251)`. That value is passed to the routine that lights the 48 front-bar LEDs,
on the path taken when the HID Caps Lock LED bit is set. This project rewrites only those
10 bytes so they load your colour instead. No instructions move, and nothing else in the image
changes. The installer runs **inside NuPhy's own web updater**. NuPhy's code downloads and
hash-checks the official firmware, enters the bootloader, erases, writes and verifies. This
project hands it the patched bytes at the last moment, after checking every assumption it can.
Details: [docs/reverse-engineering.md](docs/reverse-engineering.md).

## Install (browser, guided)

Full step-by-step guide: **[docs/installation.md](docs/installation.md)**.

1. Read [docs/recovery.md](docs/recovery.md) and decide whether you accept the risk.
2. In **Chrome or Edge** on a computer, open <https://drive.nuphy.io>. Connect the WH80 **by
   USB cable in wired mode** (not the 2.4 GHz dongle, not Bluetooth).
3. Open DevTools (`F12`) → **Console**. Paste the contents of
   [`browser/dist/wh80-caps-installer.js`](browser/dist/wh80-caps-installer.js) and press Enter.
   Chrome may first ask you to type `allow pasting`.
4. A panel appears in the bottom right. It walks you through:
   1. **Check keyboard**: exact model, USB IDs and firmware version.
   2. **Save backup**: exports all 3 profiles twice, validates 33 checksums, downloads a file
      in NuPhyIO's own format.
   3. **Prove the backup was saved**: you select the file again, and it must match the keyboard
      exactly.
   4. **Choose a colour** → **Prepare**: NuPhy's updater downloads and hash-checks the official
      image. The patch is built in memory and both SHA-256 hashes are shown. Nothing is written.
   5. **Arm**: re-checks your settings, then asks you to type `FLASH WH80 V123 #RRGGBB`. Only then
      does NuPhy's own update dialog open. Flashing happens only when you click NuPhy's **Start**.
   6. **After the update**: compare settings with your backup, then test Caps Lock.

Loading the script writes nothing. You can stop at any point before step 5, and **Disarm**
returns NuPhy's updater to normal. Reload the page before doing any normal NuPhy firmware update.

To check that the script you paste is the one in this repository, compare its SHA-256 with
[`browser/dist/wh80-caps-installer.js.sha256`](browser/dist/wh80-caps-installer.js.sha256).
You can also rebuild it yourself with `node browser/build.mjs`; the build is deterministic.

## Choosing a colour

The stock instruction slot is 10 bytes. Two channels can be any value from 0 to 255. The third
must either be **0–31** or **equal one of the other two**. That covers all pure and mixed
primaries (red, green, blue, yellow, magenta, cyan, orange, purple, amber, white) and dimmed
versions of them (for example `#800000`). For anything else, the tools suggest the nearest
colour that fits. Rules and examples: [docs/colours.md](docs/colours.md).

| Colour | Fits? | Hardware tested? |
|---|---|---|
| `#FF0000` red | yes | **yes** (one install) |
| `#00FF00`, `#0000FF`, `#FFFFFF`, `#FF8000`, `#800000`, … | yes | no |
| `#FF69B4` hot pink | no → nearest `#DA69DA` | no |

Brightness: it is not known whether the Caps Lock indicator follows the light-bar brightness
setting. A darker colour (for example `#400000`) loads smaller values, which should give a
dimmer indicator. That is also untested on hardware.

## Verify offline (no keyboard needed)

The offline tool uses only the Python 3.10+ standard library. It never talks to a keyboard.

```sh
python tools/patch_firmware.py download                    # fetch + verify the official V123 image from NuPhy into ./firmware
python tools/patch_firmware.py firmware/WH80_V123_CS_0CCE999C_20261029.bin            # dry run, red
python tools/patch_firmware.py patch firmware/WH80_V123_CS_0CCE999C_20261029.bin --colour "#00FF00"
python tools/patch_firmware.py colour "#FF69B4"            # does it fit? how is it encoded?
python tools/patch_firmware.py inspect firmware/WH80_V123_CS_0CCE999C_20261029.bin   # disassembly + branch check
python tools/patch_firmware.py check-backup my-export.json   # validate a NuPhyIO export
python tools/patch_firmware.py compare-backups before.json after.json
```

The red dry run must print candidate SHA-256
`6b6895791693d74320fdb02c0744afe022ad7acb09ae6d58012469fefaa2d789`. That is the image that was
installed successfully. The browser installer shows the same hash for the same colour, so you
can cross-check one tool against the other. `--output FILE` writes a candidate for inspection,
but it never overwrites an existing file. Don't share that file: it is derived from NuPhy's
firmware.

## Safety design

- **Exact versions only.** The stock image size, SHA-256, original instruction bytes and their
  uniqueness are all pinned in [`patches/wh80-v123.json`](patches/wh80-v123.json). The verified
  red preset's output hash is pinned too.
- **Independent check of every colour.** Generated slot bytes are decoded again by a separate
  RISC-V simulator. It accepts only `addi rd, x0, imm` / `c.li` / `c.mv` / `c.nop` writing
  `a0`–`a2`, and must reproduce the requested RGB. Only bytes inside the slot may differ.
- **NuPhy's updater does the flashing.** This project contains no flasher. NuPhy's
  download/hash-check, bootloader discovery, erase/write/readback-verify and settings
  backup/restore are all used unchanged.
- **Pinned website.** The exact NuPhyIO bundle filename and SHA-256, its Webpack module layout,
  the official release metadata (version, hash, URL, `e2Prom` = false) and a single update
  context must all match. Any drift stops the installer.
- **Your own backup, not someone else's.** No fingerprints are hard-coded. Your export is
  validated, saved and re-loaded from disk, then compared again when you arm. If anything
  changed, it stops.
- **Narrow, one-shot hook.** It only accepts the wired WH80 bootloader (`19F5:8A04`), device
  type 11, RF flag 0, EEPROM erase **off**, and stock bytes that rebuild into exactly the
  prepared candidate. It auto-disarms after 10 minutes and refuses to run twice.
- **No remote code.** The installer is one static, readable file with no dependencies, and it
  never fetches code.

## Evidence and limitations

| Claim | Basis |
|---|---|
| The slot sets the Caps Lock bar colour | Static analysis (Caps Lock mask, 48-LED loop), then **one** real install that turned the bar red |
| Red patch image hash | Reproducible offline from the official image (tested in CI when the image is supplied) |
| Other colours work | **Not tested on hardware.** Same instruction forms, independently simulated |
| Settings survive the update | NuPhy's own backup/restore is kept. Exported settings are compared afterwards. **Calibration, RF pairings and other un-exported state are not proven** |
| Physical recovery if an update fails | **Not tested.** See [docs/recovery.md](docs/recovery.md) |
| Wireless, sleep, all lighting modes after patching | **Not tested** |

If you try it, please file a hardware report using the issue template. Leave out your
configuration file, serial numbers and screenshots that show personal data.

## Repository layout

```text
patches/            version manifests (single source of truth); research/ = not flashable
tools/              offline Python CLI + wh80caps package (stdlib only)
browser/src/        installer modules (ES modules, tested directly)
browser/dist/       generated single-file installer + SHA-256 (committed, reproducible)
browser/test/       Node tests (mocked NuPhyIO page, synthetic firmware)
browser/dev/        UI harness: mock NuPhyIO page, synthetic data, no hardware access
tests/              Python tests + shared vectors (keep Python and JS in lock-step)
reference/          original handover template, preserved for provenance; not for use
docs/               installation, recovery, reverse engineering, formats, background
```

## Development

Requires Python ≥ 3.10 and Node.js ≥ 20. There are no third-party runtime dependencies.

```sh
python -m unittest discover -s tests -v      # Python tests
node --test browser/test/*.test.js           # JS tests
node browser/lint.mjs                        # syntax, forbidden patterns, privacy/repo hygiene
node browser/build.mjs                       # regenerate browser/dist after changing src or patches
node browser/build.mjs --check               # CI: dist must be up to date
node browser/dev/serve.mjs                   # UI harness: mock NuPhyIO page + TEST build on http://localhost:8765

# Opt-in integration tests against the real official image (never committed):
WH80_STOCK_BIN=firmware/WH80_V123_CS_0CCE999C_20261029.bin python -m unittest discover -s tests
WH80_STOCK_BIN=firmware/WH80_V123_CS_0CCE999C_20261029.bin node --test browser/test/*.test.js
```

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs lint and both test suites with
synthetic fixtures only. It does no USB, network or flashing. Adding a firmware version:
[docs/adding-a-firmware-version.md](docs/adding-a-firmware-version.md). Contributing:
[CONTRIBUTING.md](CONTRIBUTING.md).

## Legal

- Original code in this repository: [MIT licence](LICENSE).
- **No NuPhy firmware, website code or other NuPhy material is included or redistributed.** You
  download the official firmware from NuPhy yourself. The manifest records only hashes, offsets
  and the 10 replacement bytes.
- "NuPhy", "WH80" and "NuPhyIO" are trademarks of their owner. They are used here only to say
  which product this is compatible with. This is an independent interoperability project.
- No warranty, no liability, at your own risk: [DISCLAIMER.md](DISCLAIMER.md).
- Why this exists: [docs/background.md](docs/background.md).
