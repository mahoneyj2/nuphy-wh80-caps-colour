# Reverse-engineering notes (V123)

Everything here can be reproduced from the official image with
`python tools/patch_firmware.py inspect <stock.bin>`. No vendor code is reproduced beyond the
few instructions needed to identify the patch site.

## Image

| Item | Value |
|---|---|
| Release | Main keyboard firmware V123, 3 November 2026 |
| Release metadata | `https://drive.nuphy.io/api/nuphyIo/getLastFirmwareVersionsByType?businessId=1930159537674031106&type=1` |
| Archive | `https://cdn.nuphy.io/image/2026/11/03/8240aecd64914fa39b951fd5c59cea65.zip` |
| Member | `WH80_V123_CS_0CCE999C_20261029.bin`, 141 056 bytes |
| SHA-256 | `d11bbbf33ada74e1cd72644b9e9fd23022bf0685c11eb43f9135ca7ccc408970` |

The release API publishes the SHA-256 of the extracted `.bin`, not of the ZIP. The `CS_…` part
of the file name was **not** established to be a checksum. Hash checks here are content guards,
not proof of an authenticated signature; no claim is made about the bootloader's own checks.

## Architecture and mapping

- 32-bit RISC-V with the C (compressed) extension and WCH "XW" vendor compressed extensions. Some 16-bit opcodes in
  the image don't decode with stock tools; this project's decoder prints them as
  `<unknown16>`. **Don't assume undecoded bytes are padding.**
- Analysis maps file offset 0 to address `0x5000`.

## The Caps Lock colour site

The routine starting near `0xF6EA` reads keyboard status bytes and tests bit `0x02` (the
standard USB HID Caps Lock LED bit) on two paths. Both paths converge on `0xF70A`:

```text
0xf70a  jal  t0, 0x5230          ; prologue helper
0xf70e  c.li a4, 1
0xf710  addi a2, zero, 251       ; B  ┐
0xf714  addi a1, zero, 232       ; G  │ the 10-byte colour slot (file offset 0xA710)
0xf718  c.li a0, 15              ; R  ┘
0xf71a  sb   a4, -1764(gp)       ; status byte (unchanged)
0xf71e  jal  ra, 0x1021a         ; paint front bar (unchanged)
```

`0x1021A` copies `a0`/`a1`/`a2` into saved registers, stores them as bytes, and loops
`48` times (`addi s4, zero, 48`). For each index it calls a per-LED setter with
`(index + 96) & 0xFF` and the three channels. 48 matches the number of front-bar LEDs. In the
RISC-V calling convention arguments go in `a0, a1, a2`, so the order is **R = a0, G = a1, B = a2**.

Checks that the slot is safe to rewrite:

- **The original pattern is unique** in the image (`inspect` prints `Pattern occurrences: 1`).
- **No direct branch or jump targets the slot's interior.** `inspect` sweeps every 2-byte
  alignment of the whole image for `jal`/`branch`/`c.j`/`c.beqz`/… targets in
  `(0xF710, 0xF71A)` and finds none. The only nearby target, `0xF70A`, is before the slot. A
  sweep can't see computed jumps (`jalr`), but nothing suggests a jump table into straight-line
  argument set-up.
- **The replacement is exactly 10 bytes.** All following instructions and addresses are
  unchanged.
- **Only `a0`–`a2` are written**, and they are about to be passed as arguments anyway.

## The verified patch

```text
before: 13 06 b0 0f | 93 05 80 0e | 3d 45   addi a2,zero,251 ; addi a1,zero,232 ; c.li a0,15
after:  13 06 00 00 | 13 05 f0 0f | 81 45   addi a2,zero,0   ; addi a0,zero,255 ; c.li a1,0
```

6 bytes differ. Output SHA-256 `6b6895791693d74320fdb02c0744afe022ad7acb09ae6d58012469fefaa2d789`.
This image was installed through NuPhyIO's updater on one WH80, and the owner reported a red
Caps Lock bar.

## Generalising to other colours

See [colours.md](colours.md). Every generated slot uses only the three instruction forms the
stock and verified slots already use (`addi rd, x0, imm` and `c.li`), plus `c.mv` and `c.nop`.
It is checked by an independent decoder/simulator, in both Python and JavaScript, against shared
test vectors.

## The NuPhyIO updater (how installation works)

NuPhyIO is a React/Webpack WebHID app. The installer does not reimplement flashing. It:

1. pins the bundle `/static/js/main.b3fb29e0.js` (SHA-256 `581b8c87…cd1ff`);
2. obtains Webpack's `require` by pushing an empty, uniquely named chunk onto
   `window.webpackChunkNuPhyIO`;
3. uses module **24968**: export `f6` is the updater class (`downloadFirmware`,
   `performFirmwareUpgrade`), and `ui.WH80 === 11` is the wired WH80 device type;
4. uses module **39006**: export `po(deviceType)` returns normalised latest-release metadata
   (`versionNumber`, `sha256`, `firmwareFileUrl`, `e2Prom` as a boolean);
5. finds the single React context value that implements `loadFirmware`,
   `loadLatestVersionToBootDevice`, `updateMultipleFirmwaresToLatest` and `setCurrentUpgrader`,
   by walking the current fiber tree from `#root`'s `__reactContainer$…` key;
6. calls `ctx.loadFirmware(11, {…meta, e2Prom: false}, keyboardApi, label)` to open NuPhy's own
   confirm/backup/start dialog, even though V123 is already installed;
7. temporarily wraps `performFirmwareUpgrade(type, bytes, progress, eraseEEPROM)`. NuPhy calls it
   after its download/SHA check and bootloader discovery. The wrapper checks the target and
   rebuilds the candidate from the stock bytes it receives, then calls NuPhy's original method
   with the candidate and `eraseEEPROM = false`. NuPhy's code then erases, writes, reads back
   and finalises.

The HID protocol that NuPhy's updater uses was looked at during research. It uses 64-byte
frames: `0x81` erase, `0x80` write, `0x82` verify, `0x83` finalise, `0x84` success. **This
project deliberately does not use or reimplement it.** Using NuPhy's updater keeps its retries,
verification and RF/dongle separation intact.

Any change to the bundle name or hash, module IDs, export names, metadata or React context
makes the installer stop. A maintainer must then review the new bundle and add a new pinned
manifest. Guards must never be loosened to "make it work".

## Previous version (research only)

V122 (`WH80_V122_CS_E4EC12B4_20260902.bin`, SHA-256 `bbc09499…a9222c`) has the identical
original bytes at file offset `0xA636`. The same replacement gives `c2bb148f…24b5`. This is
recorded in [`patches/research/wh80-v122.json`](../patches/research/wh80-v122.json) with
`flash_enabled: false`. The surrounding code has not been re-reviewed, it has not been tested on
hardware, and NuPhyIO only serves the latest release anyway.
