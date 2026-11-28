"""Shared helpers for token-efficiency-routing hooks. Standard library only."""
import json
import os
import sys

MEMORY_REL = os.path.join(".claude", "memory.md")
STATS_REL = os.path.join(".claude", "token-efficiency-stats.json")
MAX_SESSIONS = 20  # stats keep only the most recent sessions


def safe_join(root, *parts):
    """Return a real, normalized path contained within root, or None."""
    try:
        base = os.path.realpath(os.path.abspath(os.fspath(root)))
        candidate = os.path.realpath(os.path.abspath(os.path.join(base, *parts)))
        if os.path.commonpath((base, candidate)) == base:
            return candidate
    except (TypeError, ValueError, OSError):
        pass
    return None


def safe_file_path(path, extension=None):
    """Return a normalized absolute file path, with an optional required extension."""
    try:
        normalized = os.path.realpath(os.path.abspath(os.fspath(path)))
        if extension and not normalized.lower().endswith(extension.lower()):
            return None
        return normalized
    except (TypeError, ValueError, OSError):
        return None


def safe_project_dir(path, trusted_root):
    """Return normalized project dir if contained in trusted_root, else trusted_root."""
    try:
        base = os.path.realpath(os.path.abspath(os.fspath(trusted_root)))
        candidate = os.path.realpath(os.path.abspath(os.fspath(path)))
        if os.path.commonpath((base, candidate)) == base:
            return candidate
    except (TypeError, ValueError, OSError):
        pass
    return base


def project_dir(data=None):
    trusted_root = os.environ.get("CLAUDE_WORKSPACE_ROOT") or os.getcwd()
    preferred = os.environ.get("CLAUDE_PROJECT_DIR") or (data or {}).get("cwd") or os.getcwd()
    return safe_project_dir(preferred, trusted_root)


def read_input():
    try:
        data = json.load(sys.stdin)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def iter_jsonl(root, path):
    """Yield each JSON object (dict) line of a .jsonl file; skip blank, bad or non-dict lines."""
    joined = safe_join(root, path)
    if joined is None:
        return
    safe_path = safe_file_path(joined, ".jsonl")
    if safe_path is None:
        return
    with open(safe_path, encoding="utf-8", errors="replace") as f:
        for raw in f:
            try:
                entry = json.loads(raw)
            except ValueError:
                continue
            if isinstance(entry, dict):
                yield entry


def memory_sections(root):
    """Return {heading: [lines]} for .claude/memory.md, or {} if missing."""
    path = safe_join(root, MEMORY_REL)
    if path is None:
        return {}
    if not os.path.isfile(path):
        return {}
    sections, heading = {}, ""
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            line = line.rstrip("\n")
            if line.startswith("## "):
                heading = line[3:].strip().lower()
                sections.setdefault(heading, [])
            elif line.startswith("- "):
                sections.setdefault(heading, []).append(line)
    return sections


def load_stats(root):
    try:
        path = safe_join(root, STATS_REL)
        if path is None:
            return {"sessions": {}}
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {"sessions": {}}


def update_stats(root, fn):
    """Locked read-modify-write of the stats file, replaced atomically.

    Sessions are kept in least- to most-recently-used order; only the last MAX_SESSIONS stay.
    """
    try:
        claude_dir = safe_join(root, ".claude")
        path = safe_join(root, STATS_REL)
        if claude_dir is None or path is None:
            return
        os.makedirs(claude_dir, exist_ok=True)
        with open(path + ".lock", "w") as lock:
            try:
                import fcntl
                fcntl.flock(lock, fcntl.LOCK_EX)
            except ImportError:
                pass  # no locking on Windows; atomic replace still prevents corruption
            stats = load_stats(root)
            fn(stats)
            sessions = stats.get("sessions")
            if isinstance(sessions, dict) and len(sessions) > MAX_SESSIONS:
                stats["sessions"] = dict(list(sessions.items())[-MAX_SESSIONS:])
            tmp = f"{path}.{os.getpid()}.tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(stats, f)
            os.replace(tmp, path)
    except Exception:
        pass
