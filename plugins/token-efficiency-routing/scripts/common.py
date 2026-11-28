"""Shared helpers for token-efficiency-routing hooks. Standard library only."""
import functools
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


def project_dir(data=None):
    """Project folder: CLAUDE_PROJECT_DIR or the hook's cwd, if it is the current folder or one of its parents; else the current folder.

    The result is always one of the folders above the current folder, never a path taken
    from the input as is.
    """
    cwd = os.path.realpath(os.path.abspath(os.getcwd()))
    trusted = [cwd]
    parent = os.path.dirname(cwd)
    while parent != trusted[-1]:
        trusted.append(parent)
        parent = os.path.dirname(parent)
    for candidate in (os.environ.get("CLAUDE_PROJECT_DIR"), (data or {}).get("cwd")):
        if candidate:
            try:
                real = os.path.realpath(os.path.abspath(os.fspath(candidate)))
            except (TypeError, ValueError, OSError):
                continue
            for folder in trusted:
                if real == folder:
                    return folder
    return cwd


@functools.lru_cache(maxsize=None)
def _transcript_listing(base):
    """All .jsonl files under base, from one folder walk per process."""
    listed = []
    for folder, _dirs, names in os.walk(base):
        for name in names:
            if name.lower().endswith(".jsonl"):
                listed.append(os.path.join(folder, name))
    return tuple(listed)


def transcript_file(path):
    """Return the path of a .jsonl transcript inside ~/.claude, else None.

    The returned path is the one the folder listing gave for that file, never the input itself.
    """
    base = os.path.realpath(os.path.expanduser("~/.claude"))
    try:
        wanted = os.path.realpath(os.path.abspath(os.fspath(path)))
    except (TypeError, ValueError, OSError):
        return None
    if not wanted.lower().endswith(".jsonl"):
        return None
    for listed in _transcript_listing(base):
        if os.path.realpath(listed) == wanted:
            return listed
    return None


def read_input():
    try:
        data = json.load(sys.stdin)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def iter_jsonl(path):
    """Yield each JSON object (dict) line of a .jsonl file; skip blank, bad or non-dict lines."""
    safe_path = transcript_file(path)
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


def _open_no_follow(path, create_only):
    """Open path for writing without following a symbolic link, and without truncating.

    create_only=True also fails if anything already exists at path, so a planted link cannot be used.
    The lock file is opened without truncation, so its contents are never cleared.
    """
    flags = os.O_WRONLY | os.O_CREAT
    if create_only:
        flags |= os.O_EXCL
    nofollow = getattr(os, "O_NOFOLLOW", 0)
    if nofollow:
        flags |= nofollow
    elif os.path.islink(path):  # platforms without O_NOFOLLOW: refuse links up front
        raise OSError(f"refusing to write through a symbolic link: {path}")
    fd = os.open(path, flags, 0o600)
    return os.fdopen(fd, "w", encoding="utf-8")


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
        with _open_no_follow(path + ".lock", create_only=False) as lock:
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
            with _open_no_follow(tmp, create_only=True) as f:
                f.write(json.dumps(stats))
            os.replace(tmp, path)
    except Exception:
        pass
