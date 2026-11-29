# NuPhyIO WH80 configuration export format

What is known about `keyboardApi.exportConfig()` and NuPhyIO's exported `.json` files, as
used by the backup checks. Field meanings are inferred from NuPhyIO's UI and are approximate.

## Structure

`exportConfig()` returns `{ success, data: { cfg }, deviceName }`. The saved file is `cfg`
itself: a JSON **array of 3 profile objects**. NuPhyIO's single-profile "mode" export is one
such object on its own, and is not accepted as a full backup.

Each profile has exactly these string fields:

| Key | Content (inferred) |
|---|---|
| `c` | Base64 of a JSON object mapping each other key to the SHA-256 of that field's **UTF-8 string** (the Base64 text, not decoded bytes) |
| `f` | function / general settings |
| `k` | key matrix / keymaps |
| `r` | actuation / Rapid Trigger |
| `d` | dynamic keystrokes |
| `m` | mod-tap |
| `t` | toggle keys |
| `n` | mode / profile name |
| `h` | macros |
| `a` | custom lighting |
| `p` | device type as a string, `"11"` for the WH80 |
| `v` | Base64 of the firmware version string, e.g. `MTIz` = `"123"` |

## Validation (Python `tools/wh80caps/config.py`, JS `browser/src/config.js`)

1. Exactly 3 profiles (from the manifest's `config.profiles`).
2. Each profile has exactly the keys `a c d f h k m n p r t v`, and all of them are strings.
3. `p` equals the manifest's `device_type_string`. `v` decodes to the expected firmware version.
   This catches **stale exports**: during research, one old file still said V114 on a V123
   keyboard.
4. `c` decodes to JSON with exactly the keys `a d f h k m n p r t v`, and each value equals
   `sha256(utf8(profile[key]))`. That is 11 × 3 = **33 checks**.
5. **Fingerprint** = `sha256(JSON.stringify(cfg.map(p => [p.a, p.d, p.f, p.h, p.k, p.m, p.n, p.r, p.t])))`.
   It covers every content field. `p` and `v` are excluded because they have their own exact
   checks.

The fingerprint is only a short handle for the user to compare by eye. All comparisons use
exact field-by-field equality. Reports name the profile and field letter, never contents.

## Observed behaviour

- Consecutive exports from an unchanged keyboard were identical.
- Between exports taken at different times, one byte of profile 1's `f` block (and its checksum)
  differed. Nothing else did. It is not known whether that byte is volatile state or a real
  settings change. So no field is ignored: the installer requires two identical exports, and
  re-checks when arming.
- These observations were confirmed on four real exports from one keyboard. The validation
  passed on all of them, and the stale V114 export was correctly rejected for V123. The exports
  are not in this repository.

## Privacy

Exports contain your keymaps, macros (which may include typed text) and the profile names. The
tools never upload them or print their contents. Don't attach them to issues.
