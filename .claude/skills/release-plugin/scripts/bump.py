#!/usr/bin/env python3
"""Bump the version in plugins/<name>/.claude-plugin/plugin.json.

Usage (from the repository root):
  python3 .claude/skills/release-plugin/scripts/bump.py <name> <patch|minor|major> [--dry-run]

Prints "<old> -> <new>". Only the "version" value changes; the rest of the
file, key order and indentation included, is kept. Exits 1 with a message on
an unknown plugin, a bad part or a version that isn't plain MAJOR.MINOR.PATCH.
"""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
PARTS = ("patch", "minor", "major")


def fail(msg):
    print(f"error: {msg}", file=sys.stderr)
    sys.exit(1)


def bump(version, part):
    m = re.fullmatch(r"(\d+)\.(\d+)\.(\d+)", version)
    if not m:
        fail(f"version {version!r} is not plain MAJOR.MINOR.PATCH; bump it by hand")
    major, minor, patch = map(int, m.groups())
    if part == "major":
        return f"{major + 1}.0.0"
    if part == "minor":
        return f"{major}.{minor + 1}.0"
    return f"{major}.{minor}.{patch + 1}"


def main(argv):
    args = [a for a in argv if a != "--dry-run"]
    dry = len(args) != len(argv)
    if len(args) != 2 or args[1] not in PARTS:
        fail("usage: bump.py <name> <patch|minor|major> [--dry-run]")
    name, part = args
    manifest = ROOT / "plugins" / name / ".claude-plugin" / "plugin.json"
    if not manifest.is_file():
        known = sorted(p.parent.parent.name for p in ROOT.glob("plugins/*/.claude-plugin/plugin.json"))
        fail(f"no plugin {name!r}; plugins: {', '.join(known)}")
    text = manifest.read_text()
    old = json.loads(text).get("version")
    if not isinstance(old, str):
        fail(f"{manifest.relative_to(ROOT)} has no string version")
    new = bump(old, part)
    pattern = r'("version"\s*:\s*")' + re.escape(old) + '"'
    updated, count = re.subn(pattern, lambda m: m.group(1) + new + '"', text, count=1)
    if count != 1 or json.loads(updated).get("version") != new:
        fail(f"could not rewrite the version in {manifest.relative_to(ROOT)}")
    if not dry:
        manifest.write_text(updated)
    print(f"{old} -> {new}")


if __name__ == "__main__":
    main(sys.argv[1:])
