# Changelog

All notable changes to this project. Versions follow [SemVer](https://semver.org/); `0.x` is
alpha.

## [Unreleased] – 0.1.0-alpha

First public structure, built from the original single-experiment handover
([docs/history/HANDOVER.md](docs/history/HANDOVER.md)).

### Added
- **Custom colours.** A colour planner encodes any RGB that fits the existing 10-byte slot (one
  channel 0–31, or two equal channels) and suggests the nearest colour for the rest. Every slot
  is checked by an independent RISC-V decoder/simulator. Shared Python/JS test vectors keep both
  implementations identical.
- **Guided browser installer** (`browser/dist/wh80-caps-installer.js`). A step-by-step panel on
  the official NuPhyIO page, generated from small, tested ES modules with the manifests embedded.
  The build is deterministic and has a published SHA-256.
- **Per-user backup workflow** that replaces the hard-coded personal fingerprint: two identical
  validated exports, a downloaded file in NuPhyIO's own format, a re-selected file proven
  identical, a re-check when arming, and a post-update comparison by field.
- Pinning of the NuPhyIO bundle **content** hash, in addition to its filename.
- Arm/disarm lifecycle: typed confirmation phrase including the colour; one-shot hook;
  auto-disarm after 10 minutes; restore on cancel or dialog failure.
- Offline CLI subcommands: `patch` (accepts `.bin` or NuPhy's `.zip`, `--colour`, `--preset`,
  `--nearest`), `colour`, `inspect` (disassembly + all-alignment branch sweep), `download`,
  `check-backup`, `compare-backups`, `manifests`.
- Manifest schema v2 with strict validation: one manifest per firmware image, presets with
  pinned output hashes, a `flash_enabled` gate and a `patches/research/` area. V122 is recorded
  as research-only.
- Python and Node test suites with synthetic fixtures, opt-in real-image tests, a repository
  hygiene/privacy lint, and GitHub Actions CI.
- Documentation: installation, recovery checklist, reverse-engineering notes, colours,
  configuration format, adding a firmware version, background (anonymised NuPhy support
  exchange), disclaimer, security policy.

### Preserved
- The verified V123 red patch, unchanged: offset `0xA710`, `1306b00f9305800e3d45` →
  `130600001305f00f8145`, output SHA-256 `6b689579…2d789`. Tests assert that the v2 manifest
  matches the original v1 manifest ([reference/](reference/)) value for value.
- The original redacted browser template and its test, kept in `reference/` for provenance.
  **Not for use.**

### Known limitations
- Only `#FF0000` on V123 has been reported working, on one keyboard. Recovery and rollback are
  untested. Un-exported state (calibration, RF pairings) is not proven to be preserved.
