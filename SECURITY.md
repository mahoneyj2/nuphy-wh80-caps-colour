# Security policy

## Reporting

Please report security problems **privately**, using GitHub's *Report a vulnerability* button
(private security advisories) on this repository. Don't open a public issue for them.

Examples of security issues:

- any way the installer could write an image other than the exact prepared candidate, write to
  the wrong device, erase EEPROM, or touch RF/dongle firmware;
- any way a safety check (version, hash, bundle pin, backup comparison, one-shot hook) can be
  bypassed by page content or by unexpected input;
- the built `browser/dist` file differing from what `node browser/build.mjs` produces from the
  tagged sources;
- the tools leaking configuration contents (keymaps or macros) to logs, files or the network.

## Trust model

- The installer runs inside the official NuPhyIO page. It trusts NuPhy's site to the same
  extent that NuPhy's normal updater does, and it adds content pins: the bundle hash and the
  firmware hash. It does not defend against a compromised browser or computer.
- The firmware SHA-256 checks are content guards. They do not prove NuPhy's signing; no claim
  is made about the bootloader's own verification.
- Verify the script you paste: compare it with `browser/dist/wh80-caps-installer.js.sha256`, or
  rebuild it yourself. Only use copies from this repository's tagged releases or commits.

## Supported versions

Only the latest release of this project is supported.
