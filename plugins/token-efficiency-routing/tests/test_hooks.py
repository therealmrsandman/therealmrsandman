"""Run: python3 -B tests/test_hooks.py  (from the plugin root)"""
import json, os, subprocess, sys, tempfile, threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HOME = tempfile.mkdtemp()  # stands in for the user's home folder: projects and transcripts must live under it
os.environ["HOME"] = HOME
CONFIG = os.path.join(HOME, ".claude")  # stands in for ~/.claude
os.makedirs(CONFIG)
sys.path.insert(0, os.path.join(ROOT, "scripts"))
from common import MEMORY_REL, STATS_REL  # noqa: E402

def run(script, payload, proj, session=None):
    env = dict(os.environ, CLAUDE_PLUGIN_ROOT=ROOT, CLAUDE_PROJECT_DIR=proj)
    env.pop("CLAUDE_CODE_SESSION_ID", None)  # tests must not see the session running them
    if session:
        env["CLAUDE_CODE_SESSION_ID"] = session
    p = subprocess.run([sys.executable, "-B", os.path.join(ROOT, "scripts", script)],
                       input=json.dumps(payload), capture_output=True, text=True, env=env, cwd=proj)  # hooks run in the project folder
    return p.returncode, p.stdout

def project(memory=""):
    d = tempfile.mkdtemp(dir=HOME)
    os.makedirs(os.path.dirname(os.path.join(d, MEMORY_REL)))
    open(os.path.join(d, MEMORY_REL), "w").write(memory)
    return d

def transcript(entries):
    f = tempfile.NamedTemporaryFile("w", suffix=".jsonl", delete=False, dir=CONFIG)
    f.write("\n".join(json.dumps(e) for e in entries)); f.close()
    return f.name

TOOL = {"type": "assistant", "message": {"content": [{"type": "tool_use"}]}}
FAIL = []
def check(name, cond):
    print(("PASS " if cond else "FAIL ") + name)
    if not cond: FAIL.append(name)

# 1. recall matches whole words only
p = project("## misc\n- latest release uses report.py export\n- port 8080 for proxy\n")
_, out = run("recall.py", {"prompt": "which port?"}, p)
check("recall whole-word", "port 8080" in out and "latest release" not in out)

# 2. stop ignores meta user entries (skill loads) when counting tools
t = transcript([{"type": "user", "message": {"content": "do task"}}, TOOL, TOOL,
                {"type": "user", "isMeta": True, "message": {"content": [{"type": "text", "text": "skill body"}]}},
                TOOL, TOOL])
_, out = run("stop.py", {"transcript_path": t}, p)
check("stop ignores isMeta reset", '"block"' in out)

# 3. concurrent stats writes keep valid JSON and all counts
p = project("")
def hit(i): run("recall.py", {"prompt": "x", "session_id": "s"}, p)
ts = [threading.Thread(target=hit, args=(i,)) for i in range(20)]
[t.start() for t in ts]; [t.join() for t in ts]
try:
    n = json.load(open(os.path.join(p, STATS_REL)))["sessions"]["s"]["prompts"]
except Exception:
    n = -1
check("stats concurrent prompts == 20", n == 20)

# 4. robustness: odd input never crashes
rc1, _ = run("recall.py", {"prompt": None}, p)
bad = tempfile.NamedTemporaryFile("wb", suffix=".jsonl", delete=False, dir=CONFIG); bad.write(b'\xff\xfe{bad\n'); bad.close()
rc2, _ = run("stop.py", {"transcript_path": bad.name}, p)
rc3, _ = run("stop.py", {"transcript_path": None}, p)
check("odd input exit 0", (rc1, rc2, rc3) == (0, 0, 0))

# 4b. path-like hook inputs outside the .jsonl format are ignored
rc4, _ = run("stop.py", {"transcript_path": "/tmp/not-a-transcript.txt"}, p)
check("non-jsonl transcript ignored", rc4 == 0)

# 5. /token-report counts subagent transcripts
q = project()
d = tempfile.mkdtemp(dir=CONFIG); main = os.path.join(d, "sid.jsonl")  # transcripts live in the config folder
os.makedirs(os.path.join(d, "sid", "subagents"))
u = lambda i: json.dumps({"message": {"id": i, "usage": {"output_tokens": 100}}}) + "\n"
open(main, "w").write(u("a")); open(os.path.join(d, "sid", "subagents", "x.jsonl"), "w").write(u("b"))
json.dump({"last": "sid", "sessions": {"sid": {"transcript": main}}}, open(os.path.join(q, STATS_REL), "w"))
_, out = run("token_report.py", {}, q)
check("report includes agent tokens", "| Output tokens | 200 |" in out)

# 5b. with two sessions recorded, /token-report shows the one running it, not the last to prompt
other = os.path.join(d, "other.jsonl"); open(other, "w").write(u("c"))
json.dump({"last": "other", "sessions": {"sid": {"transcript": main}, "other": {"transcript": other}}},
          open(os.path.join(q, STATS_REL), "w"))
_, mine = run("token_report.py", {}, q, session="sid")
_, fallback = run("token_report.py", {}, q)
check("report follows CLAUDE_CODE_SESSION_ID", "| Output tokens | 200 |" in mine and "| Output tokens | 100 |" in fallback)

# 6. a slash command after a saved task starts a new task: no second memory prompt
cmd = {"type": "user", "message": {"content": "<command-name>/token-report</command-name>"}}
t = transcript([{"type": "user", "message": {"content": "do task"}}, TOOL, TOOL, TOOL, cmd,
                {"type": "assistant", "message": {"content": [{"type": "text", "text": "report"}]}}])
_, out = run("stop.py", {"transcript_path": t}, p)
check("stop resets after <command- prompt", out.strip() == "")
t = transcript([{"type": "user", "message": {"content": "do task"}}, TOOL, TOOL,
                {"type": "user", "message": {"content": "<local-command-stdout>ok</local-command-stdout>"}}, TOOL])
_, out = run("stop.py", {"transcript_path": t}, p)
check("stop keeps counting past <local-command output", '"block"' in out)

# 7. stats keep only the 20 most recent sessions
r = project()
for i in range(25):
    run("recall.py", {"prompt": "x", "session_id": f"s{i}"}, r)
run("recall.py", {"prompt": "x", "session_id": "s0"}, r)  # s0 was pruned; now it is the newest again
ids = list(json.load(open(os.path.join(r, STATS_REL)))["sessions"])
check("stats pruned to 20 most recent", len(ids) == 20 and ids[-1] == "s0" and "s5" not in ids and "s6" in ids)

# project_dir must use CLAUDE_PROJECT_DIR even when it is outside the current folder.
from common import project_dir  # noqa: E402
_inside_home = tempfile.mkdtemp(dir=HOME)
os.environ["CLAUDE_PROJECT_DIR"] = _inside_home
_here = os.getcwd(); os.chdir(_inside_home)
check("project_dir uses CLAUDE_PROJECT_DIR when it is the current folder", os.path.realpath(project_dir()) == os.path.realpath(_inside_home))
_sub = os.path.join(_inside_home, "sub"); os.makedirs(_sub); os.chdir(_sub)
check("project_dir uses CLAUDE_PROJECT_DIR when it is a parent of the current folder", os.path.realpath(project_dir()) == os.path.realpath(_inside_home))
os.chdir(_here)
_outside = tempfile.mkdtemp()  # not the current folder or a parent: must not be trusted
os.environ["CLAUDE_PROJECT_DIR"] = _outside
check("project_dir ignores CLAUDE_PROJECT_DIR outside the current folder", os.path.realpath(project_dir()) == os.path.realpath(os.getcwd()))
# iter_jsonl must refuse a transcript outside the config folder, and read one inside it.
from common import iter_jsonl  # noqa: E402
_outside_t = tempfile.NamedTemporaryFile("w", suffix=".jsonl", delete=False); _outside_t.write('{"a": 1}\n'); _outside_t.close()
check("transcript outside config folder is refused", list(iter_jsonl(_outside_t.name)) == [])
_inside_t = os.path.join(CONFIG, "inside.jsonl"); open(_inside_t, "w").write('{"a": 1}\n')
from common import _transcript_listing  # noqa: E402
_transcript_listing.cache_clear()  # the listing is cached per process; this process listed the folder before the file existed
check("transcript inside config folder is read", list(iter_jsonl(_inside_t)) == [{"a": 1}])
# CLAUDE_CONFIG_DIR is not used: a transcript there is ignored
_env_dir = tempfile.mkdtemp(dir=HOME); _env_t = os.path.join(_env_dir, "env.jsonl"); open(_env_t, "w").write('{"a": 1}\n')
os.environ["CLAUDE_CONFIG_DIR"] = _env_dir
check("CLAUDE_CONFIG_DIR is ignored", list(iter_jsonl(_env_t)) == [])
os.environ.pop("CLAUDE_CONFIG_DIR")

# session_start must not crash on a SKILL.md that is not valid UTF-8. Run a copy so the repo is untouched.
import shutil  # noqa: E402
_copy = tempfile.mkdtemp(dir=HOME)
shutil.copytree(os.path.join(ROOT, "scripts"), os.path.join(_copy, "scripts"))
os.makedirs(os.path.join(_copy, "skills", "token-efficiency-routing"))
open(os.path.join(_copy, "skills", "token-efficiency-routing", "SKILL.md"), "wb").write(b"---\nname: x\n---\n\xff\xfe rules\n")
_p = subprocess.run([sys.executable, "-B", os.path.join(_copy, "scripts", "session_start.py")],
                    input="{}", capture_output=True, text=True, env=dict(os.environ), cwd=HOME)
check("session_start survives a non-UTF-8 SKILL.md", _p.returncode == 0)

# update_stats must not write through a symbolic link planted at the lock path.
from common import update_stats  # noqa: E402
_proj = project()
os.makedirs(os.path.join(_proj, ".claude"), exist_ok=True)
_victim = os.path.join(HOME, "victim.txt"); open(_victim, "w").write("keep me")
os.symlink(_victim, os.path.join(_proj, ".claude", "token-efficiency-stats.json.lock"))
update_stats(_proj, lambda s: s.setdefault("sessions", {}).update({"x": {}}))
check("lock symlink does not truncate its target", open(_victim).read() == "keep me")

# A stats file that is a link to a file outside the project must not be read or written.
from common import load_stats  # noqa: E402
_proj2 = project()
os.makedirs(os.path.join(_proj2, ".claude"), exist_ok=True)
_private = os.path.join(HOME, "private.json"); open(_private, "w").write('{"sessions": {"secret": {"tokens": 1}}}')
os.symlink(_private, os.path.join(_proj2, ".claude", "token-efficiency-stats.json"))
check("stats link outside the project is not loaded", load_stats(_proj2) == {"sessions": {}})
update_stats(_proj2, lambda s: s.setdefault("sessions", {}).update({"x": {}}))
check("stats link outside the project is not written", open(_private).read() == '{"sessions": {"secret": {"tokens": 1}}}')

sys.exit(1 if FAIL else 0)
