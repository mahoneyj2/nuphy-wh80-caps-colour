# Recovery checklist (not a guarantee)

> [!IMPORTANT]
> **No recovery procedure for the WH80 has been tested by this project.** This page says what
> is known, what is assumed, and what to do. It does not promise that a keyboard can be revived.

## What is known

| Fact | Source |
|---|---|
| Application USB ID `19F5:A011`, bootloader `19F5:8A04` | NuPhy's device catalogue as used by NuPhyIO; the bootloader was found during the one real install |
| NuPhyIO's updater verifies each written block (read-back) and reports success/failure | Static review of NuPhyIO's updater; behaviour seen once |
| The installed patch ran and the keyboard worked afterwards | One owner report |
| There is a physical button under the Caps Lock keycap | Observed on the test keyboard. **What it does is not established** |

## What is NOT known / assumed

- Whether the bootloader survives a failed or interrupted write. Usually it lives in a separate
  region that the application update doesn't erase, but this is **assumed, not tested**.
- What the button under Caps Lock does, and the timing or key combination (if any) that enters
  the bootloader. NuPhy's help pages describe reset buttons for some keyboards, but not this
  WH80 behaviour.
- Whether NuPhyIO can re-flash a keyboard that is stuck in bootloader mode, and how its UI
  behaves in that case.
- Whether calibration data, RF pairings and other settings that are not in the export survive.

This project will **not** suggest guessed button timings, shorting PCB pads, or undocumented
factory-reset procedures.

## Before you flash

- [ ] You have a verified backup file (installer steps 2–3) and know where it is.
- [ ] You have a spare keyboard.
- [ ] Direct USB cable, wired mode, stable power, no sleep.
- [ ] You have read NuPhy's official manual and FAQ for your model:
      <https://nuphy.com/pages/user-manual>, <https://www.nuphy.io/en-US/commonProblem>.
- [ ] You accept that the keyboard may not be recoverable.

## During an update

- **Never** interrupt an active write: don't unplug, reload, close the tab, or let the computer
  sleep.
- If the progress bar seems stuck, wait several minutes before doing anything.

## If the update fails or the keyboard misbehaves

1. **Stop.** Don't retry flashing again and again. Each attempt erases and rewrites flash.
2. Record everything: the exact message in NuPhy's dialog, the helper panel's log, and the
   browser console (`F12`). Don't include your configuration file.
3. Unplug nothing until NuPhy's dialog has finished or clearly failed.
4. Check what the computer sees. On Windows, look at Device Manager → *Human Interface
   Devices* / *USB*. On macOS, *System Information → USB*. On Linux, `lsusb`. Look for
   `19F5:A011` (normal) or `19F5:8A04` (bootloader).
5. **Planned rollback route, untested:** reload <https://drive.nuphy.io> **without** this
   script, reconnect, and see whether NuPhyIO offers to (re)install official firmware. Only the
   unmodified official image should be used. This project has not verified that this works from
   a failed state.
6. If the keyboard still works but settings are wrong, re-import your backup file with
   NuPhyIO's normal **Import** function.
7. Open an issue with your notes (template: *Hardware report*). Never attach firmware or
   configuration files.

## Returning to stock firmware (from a working patched keyboard)

This route is planned but **requires testing** before it can be relied on. Start a clean session
(a freshly reloaded NuPhyIO page, with this script not loaded) and use NuPhy's normal firmware
update when NuPhy offers one. A newer official release overwrites the patched image. The
project would like a volunteer report of an exact return to stock V123.

## Help this page improve

To move from "assumed" to "tested", we need reports that:

1. confirm whether an interrupted or failed update can be recovered, and how;
2. document an official, NuPhy-described bootloader entry method for the WH80, if one exists;
3. confirm a clean return to the exact official image.

Until then, the project stays at **alpha**.
