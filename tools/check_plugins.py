#!/usr/bin/env python3
"""Fail if a plugin's metadata is out of sync across the marketplace.

Checks every directory under plugins/ against the plugin-checklist skill
(.claude/skills/plugin-checklist/SKILL.md):

- plugins/<name>/.claude-plugin/plugin.json exists with name, version,
  description and author, and its name matches the directory
- plugins/<name>/README.md and LICENSE exist
- .claude-plugin/marketplace.json lists it with source ./plugins/<name>
  and the same description as plugin.json
- the root README.md links it in the plugin table
- .github/workflows/tests.yml runs `claude plugin validate plugins/<name>`
- tools/types/claude-code.d.ts was written by the Claude Code version that
  tests.yml pins

Also fails on marketplace entries or README rows for plugins that don't exist.
Run from the repository root: python3 tools/check_plugins.py
"""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load_json(path, errors):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        errors.append(f"{path.relative_to(ROOT)}: missing")
    except json.JSONDecodeError as exc:
        errors.append(f"{path.relative_to(ROOT)}: invalid JSON ({exc})")
    return None


def main():
    errors = []
    plugin_dirs = sorted(p for p in (ROOT / "plugins").iterdir() if p.is_dir())
    names = {p.name for p in plugin_dirs}

    marketplace = load_json(ROOT / ".claude-plugin" / "marketplace.json", errors) or {}
    entries = {e.get("name"): e for e in marketplace.get("plugins", [])}
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    readme_links = set(re.findall(r"\]\(plugins/([^/)]+)/?\)", readme))
    workflow = (ROOT / ".github" / "workflows" / "tests.yml").read_text(encoding="utf-8")

    for d in plugin_dirs:
        name = d.name
        manifest = load_json(d / ".claude-plugin" / "plugin.json", errors) or {}
        for key in ("name", "version", "description", "author"):
            if not manifest.get(key):
                errors.append(f"{name}: plugin.json has no '{key}'")
        if manifest.get("name") and manifest["name"] != name:
            errors.append(f"{name}: plugin.json name is '{manifest['name']}'")
        for f in ("README.md", "LICENSE"):
            if not (d / f).is_file():
                errors.append(f"{name}: missing {f}")

        entry = entries.get(name)
        if entry is None:
            errors.append(f"{name}: not listed in marketplace.json")
        else:
            if entry.get("source") != f"./plugins/{name}":
                errors.append(f"{name}: marketplace source is '{entry.get('source')}'")
            if entry.get("description") != manifest.get("description"):
                errors.append(
                    f"{name}: description differs\n"
                    f"    plugin.json:      {manifest.get('description')!r}\n"
                    f"    marketplace.json: {entry.get('description')!r}"
                )

        if name not in readme_links:
            errors.append(f"{name}: no row in the root README.md plugin table")
        if not re.search(rf"claude plugin validate plugins/{re.escape(name)}\s*$", workflow, re.M):
            errors.append(f"{name}: tests.yml doesn't run 'claude plugin validate plugins/{name}'")

    pin = re.search(r"@anthropic-ai/claude-code@(\S+)", workflow)
    types_path = ROOT / "tools" / "types" / "claude-code.d.ts"
    try:
        first_line = types_path.read_text(encoding="utf-8").split("\n", 1)[0]
    except FileNotFoundError:
        first_line = ""
    written = re.match(r"// Written by Claude Code (\S+?)\.?$", first_line)
    if not pin:
        errors.append("tests.yml doesn't pin @anthropic-ai/claude-code@<version>")
    elif not written:
        errors.append(f"{types_path.relative_to(ROOT)}: missing, or its first line doesn't name the Claude Code version")
    elif written.group(1) != pin.group(1):
        errors.append(
            f"{types_path.relative_to(ROOT)} is from Claude Code {written.group(1)}, "
            f"but tests.yml pins {pin.group(1)}: refresh it (see the plugin-checklist skill)"
        )

    for extra in sorted((set(entries) - names) - {None}):
        errors.append(f"{extra}: in marketplace.json but plugins/{extra} doesn't exist")
    for extra in sorted(readme_links - names):
        errors.append(f"{extra}: in README.md but plugins/{extra} doesn't exist")

    if errors:
        print("Plugin metadata is out of sync (see .claude/skills/plugin-checklist/SKILL.md):")
        for e in errors:
            print(f"  - {e}")
        return 1
    print(f"OK: {len(plugin_dirs)} plugins in sync.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
