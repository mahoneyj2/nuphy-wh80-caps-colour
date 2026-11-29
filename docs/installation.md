# Installation guide (WH80, firmware V123)

> [!WARNING]
> Unofficial and experimental. It may make your keyboard unusable, and recovery is unproven.
> Read [DISCLAIMER.md](../DISCLAIMER.md) and [recovery.md](recovery.md) first.

## Before you start

You need:

- A NuPhy WH80 on **main firmware V123**. NuPhyIO shows the version. If NuPhy has released a
  newer version, this build refuses to run.
- A desktop or laptop with **Google Chrome or Microsoft Edge**. WebHID is required, so
  Firefox and Safari won't work.
- A **direct USB cable** to the computer. No hub, dock or KVM switch. Set the keyboard to
  **wired mode**.
- Stable power: plug in a laptop, and turn off automatic sleep for the session.
- A **spare keyboard**, in case this one stops responding.
- About 15 minutes without interruptions.

Close any other app that might talk to the keyboard. Don't use NuPhyIO in a second tab at the
same time.

## 1. Get the installer script

Use the script from this repository, at a release tag or a commit you trust:
[`browser/dist/wh80-caps-installer.js`](../browser/dist/wh80-caps-installer.js).

Optional but recommended: check its hash.

```powershell
Get-FileHash .\wh80-caps-installer.js -Algorithm SHA256
```

```sh
sha256sum wh80-caps-installer.js    # Linux
shasum -a 256 wh80-caps-installer.js  # macOS
```

The result must equal the value in
[`wh80-caps-installer.js.sha256`](../browser/dist/wh80-caps-installer.js.sha256). You can also
read the script: it is one plain, unminified file.

## 2. Open NuPhyIO and connect

1. Go to <https://drive.nuphy.io>. Check the address bar, and use no other site.
2. Connect the WH80 in NuPhyIO as you normally would, and allow the browser's device prompt.
3. Optional: make a normal export of your settings with NuPhyIO's own export button too.

## 3. Load the helper

1. Press `F12` (or `Ctrl+Shift+J`; on macOS `Cmd+Option+J`) and open the **Console** tab.
2. The first time, Chrome may refuse pastes and ask you to type `allow pasting`. Do that.
3. Paste the **whole** script and press Enter.

A panel titled **WH80 Caps Lock colour** appears in the bottom-right corner. Nothing has been
written to the keyboard. If you see an error such as *"NuPhyIO website bundle changed"*, stop.
NuPhy has updated their site, and this build has not been reviewed against the new version.

The same steps are also available from the console, e.g. `await wh80Caps.checkKeyboard()`.

## 4. Follow the panel

### Step 1: Check keyboard
Confirms the device is a wired WH80 (`19F5:A011`, device type 11) on a supported firmware
version.

### Step 2: Back up settings
Exports your configuration (all 3 profiles) **twice**. Both exports must pass all 33 field
checksums and be identical. The panel then downloads a file such as
`WH80_V123_backup_2026-11-29_1a2b3c4d.json`. It is in NuPhyIO's own export format, so
NuPhyIO's normal **Import** can restore it.

Keep this file. It contains your keymaps and macros, so don't post it publicly.

### Step 3: Prove the backup was saved
Click **Select backup file…** and choose the file you just downloaded. Your browser reported
starting a download, but that doesn't prove the file reached your disk. This step does. The file
must validate and be **identical** to two fresh exports from the keyboard. You can also select
an existing NuPhyIO export instead, as long as it still matches the keyboard exactly.

### Step 4: Choose a colour and prepare
- Pick a colour with the colour picker, type `#RRGGBB`, or click a preset. **Red `#FF0000` is
  the only colour reported working on hardware.** Others are labelled *untested*.
- If a colour can't be encoded, the panel explains why and offers the nearest colour that fits.
  See [colours.md](colours.md).
- Click **Prepare**. NuPhy's own updater downloads the official V123 firmware and checks its
  SHA-256. The patch is built in memory and shown:

  ```text
  Colour     #FF0000  (hardware-tested)
  Stock      d11bbbf3…c408970
  Candidate  6b689579…2d789
  Changed    6 bytes; EEPROM erase: no
  ```

  Still nothing is written. Optionally, compare the candidate hash with the offline tool:
  `python tools/patch_firmware.py patch <stock.bin> --colour "#FF0000"`.

### Step 5: Install
1. Click **Arm & open NuPhy update dialog**. Your settings are exported and compared with your
   backup again. If anything changed, it stops and asks for a new backup.
2. A browser prompt shows the risks and both hashes. Type the exact phrase it asks for, e.g.
   `FLASH WH80 V123 #FF0000`. Anything else cancels.
3. **NuPhy's normal firmware update dialog** opens. It may offer its own settings backup; keep
   it enabled. Click **Start** only if you accept the risk.
4. **Do not unplug, sleep, close or reload the tab** until NuPhy reports that the update has
   finished and the keyboard has reconnected.

Changed your mind before clicking Start? Click **Disarm** in the panel, or reload the page.
Disarm also happens automatically after 10 minutes.

### Step 6: After the update
1. Let NuPhy finish restoring settings, then click **Compare with this session's backup**. If
   you reloaded the page, load the script again and use **Compare with a backup file…**. Any
   differing profile/field is listed by name, never by content.
2. Press Caps Lock: the front bar should show your colour. Press it again: your normal lighting
   should return.
3. Type normally, check your layers/profiles, macros, Rapid Trigger/actuation, then the
   2.4 GHz and Bluetooth modes.
4. **Reload the page** before using NuPhyIO for anything else, especially an ordinary firmware
   update.
5. Please report your result (good or bad) with the *Hardware report* issue template.

## If something goes wrong

**Stop.** Don't repeatedly retry flashing. Write down the exact error text from the panel/log
and from NuPhy's dialog. Then follow [recovery.md](recovery.md).

## Going back to stock

To return to NuPhy's unmodified firmware, start from a **freshly reloaded** NuPhyIO page,
without this script loaded. NuPhy's site normally only offers an update when one is available,
so re-installing the same V123 may not be offered as a normal action. This rollback route is
**not yet tested**; see [recovery.md](recovery.md). When NuPhy publishes a newer firmware,
installing it normally replaces this patch, and the Caps Lock colour returns to NuPhy's default.
