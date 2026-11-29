# Contributing

Thanks for helping! Some rules keep this project safe and legal to publish.

## Never submit

- NuPhy firmware images (stock or patched), ZIPs, or NuPhyIO website bundles/code.
- Configuration exports or backups, including your own. They contain keymaps and macros.
- Screenshots or logs that show serial numbers, email addresses, or account details.
- Code that loosens a safety check so that an unreviewed version "just works".

CI runs `node browser/lint.mjs`. It rejects firmware/archive/image/email files, email addresses
and stray configuration exports in the tree, but please check yourself as well.

## Hardware reports are the most useful contribution

Use the **Hardware report** issue template. Say which firmware version, which colour, the
candidate SHA-256 shown by the tool, and what worked or didn't. Also include the post-update
settings comparison result: field letters only, which is all the tool prints.

## Code changes

- Keep Python (`tools/wh80caps`) and JavaScript (`browser/src`) behaviour identical. Shared
  vectors live in `tests/vectors/`. If you deliberately change the colour planner, regenerate
  the vectors and explain why in the PR.
- Safety checks fail closed. New behaviour needs tests for both success **and** refusal.
- No runtime dependencies, no minification, no fetching remote code.
- After changing `browser/src` or `patches/`, run `node browser/build.mjs` and commit
  `browser/dist`. CI checks that it is up to date.
- Run everything locally:

  ```sh
  python -m unittest discover -s tests -v
  node --test browser/test/*.test.js
  node browser/lint.mjs
  node browser/build.mjs --check
  ```

## New firmware versions

Follow [docs/adding-a-firmware-version.md](docs/adding-a-firmware-version.md). New versions
start in `patches/research/` and are enabled only after a code review **and** a hardware test.

## Status changes

The project stays **alpha** until there are several independent successful installs, a
post-flash settings comparison, and a tested recovery/rollback path.
