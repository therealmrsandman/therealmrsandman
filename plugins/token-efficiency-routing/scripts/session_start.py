"""SessionStart: load core rules plus saved state and lessons from project memory."""
import os
import re

from common import MEMORY_REL, memory_sections, project_dir, read_input, safe_join

data = read_input()
plugin_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
skill = safe_join(plugin_root, "skills", "token-efficiency-routing", "SKILL.md")

try:
    if skill is not None:
        with open(skill, encoding="utf-8", errors="replace") as f:
            text = re.sub(r"\A---\n.*?\n---\n", "", f.read(), flags=re.S).strip()
        print("Token-efficiency rules (already loaded; do not invoke the skill again):\n")
        print(text)
except OSError:
    pass

sections = memory_sections(project_dir(data))
for name in ("state", "lessons"):
    lines = sections.get(name)
    if lines:
        print(f"\n## {name} (from {MEMORY_REL})")
        print("\n".join(lines[-15:]))
