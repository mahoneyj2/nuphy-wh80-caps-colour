# Reference material (provenance only, do not use)

These files are from the original handover, kept unchanged so that the published code can be
audited against what was actually installed in the single successful hardware experiment.

| File | What it is |
|---|---|
| `wh80_v123_installer.template.js` | The console script mechanism used in the real install, with the owner's settings fingerprint replaced by a placeholder. **It fails closed as supplied and is not an installer.** Use `browser/dist/wh80-caps-installer.js` instead. |
| `wh80-v123-caps-red.v1.json` | The original v1 manifest. `tests/test_manifest.py` asserts that `patches/wh80-v123.json` matches it value for value. |

`tests/test_browser_reference.cjs` still exercises the template against a locally supplied
stock image:

```sh
node tests/test_browser_reference.cjs firmware/WH80_V123_CS_0CCE999C_20261029.bin
```
