"""SessionStart: load core rules plus saved state and lessons from project memory."""
import os
import re

from common import MEMORY_REL, memory_sections, project_dir, read_input, safe_join

data = read_input()
default_plugin_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
env_plugin_root = os.environ.get("CLAUDE_PLUGIN_ROOT")
plugin_root = default_plugin_root
if env_plugin_root:
    try:
        env_root = os.path.realpath(os.path.abspath(os.fspath(env_plugin_root)))
        default_root = os.path.realpath(os.path.abspath(default_plugin_root))
        if env_root == default_root:
            plugin_root = env_root
    except (TypeError, ValueError, OSError):
        pass
skill = safe_join(plugin_root, "skills", "token-efficiency-routing", "SKILL.md")

try:
    if skill is not None:
        text = open(skill, encoding="utf-8").read()
        text = re.sub(r"\A---\n.*?\n---\n", "", text, flags=re.S).strip()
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
