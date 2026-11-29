#!/usr/bin/env python3
"""Offline, hash-pinned NuPhy WH80 Caps Lock colour patcher.

No USB access and no flashing. See README.md and `patch_firmware.py --help`.
Python 3.10+, standard library only.
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from wh80caps.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
