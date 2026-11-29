#!/usr/bin/env python3
"""Tiny stdlib-only Python lint: compiles every file and flags unused imports
and bare excepts. Keeps CI free of third-party tools."""
from __future__ import annotations

import ast
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def check(path: Path) -> list[str]:
    src = path.read_text(encoding="utf-8")
    try:
        tree = ast.parse(src, filename=str(path))
    except SyntaxError as exc:
        return [f"{path}:{exc.lineno}: syntax error: {exc.msg}"]
    problems = []
    imported: dict[str, int] = {}
    for node in ast.walk(tree):
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            if isinstance(node, ast.ImportFrom) and node.module == "__future__":
                continue
            line = src.splitlines()[node.lineno - 1]
            if "noqa" in line:
                continue
            for alias in node.names:
                name = (alias.asname or alias.name).split(".")[0]
                imported[name] = node.lineno
        if isinstance(node, ast.ExceptHandler) and node.type is None:
            problems.append(f"{path}:{node.lineno}: bare except")
    used = {n.id for n in ast.walk(tree) if isinstance(n, ast.Name)}
    used |= {n.value.id for n in ast.walk(tree) if isinstance(n, ast.Attribute) and isinstance(n.value, ast.Name)}
    # names referenced in string annotations / __all__
    used |= {c.value for c in ast.walk(tree) if isinstance(c, ast.Constant) and isinstance(c.value, str)}
    for name, line in imported.items():
        if name not in used and not any(name in str(c.value) for c in ast.walk(tree) if isinstance(c, ast.Constant) and isinstance(c.value, str)):
            problems.append(f"{path.relative_to(ROOT)}:{line}: unused import '{name}'")
    return problems


def main() -> int:
    files = sorted(p for d in ("tools", "tests") for p in (ROOT / d).rglob("*.py") if "__pycache__" not in p.parts)
    problems = [p for f in files for p in check(f)]
    for p in problems:
        print(p)
    print(f"python lint: {len(files)} files, {len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
