// Case evidence store: <root>/osint-cases/<case>/evidence.jsonl + artifacts/<id>.<ext>
import { mkdir, writeFile, appendFile, readFile, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";

const CASE_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const EXT_RE = /^[a-z0-9]{1,8}$/;
const locks = new Map();

export function assertCaseName(name) {
  if (typeof name !== "string" || !CASE_RE.test(name)) throw new Error(`invalid case name: ${name}`);
}

export function caseDir(root, caseName) {
  assertCaseName(caseName);
  return join(root, "osint-cases", caseName);
}

async function readLines(file) {
  try {
    return (await readFile(file, "utf8")).split("\n").filter(Boolean);
  } catch (e) {
    if (e.code === "ENOENT") return [];
    throw e;
  }
}

// Claim the next free id on disk (O_EXCL), so separate server processes never share one.
async function claimId(dir, start) {
  for (let n = start; ; n++) {
    const id = "e" + String(n).padStart(4, "0");
    try {
      await writeFile(join(dir, "ids", id), "", { flag: "wx" });
      return id;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
  }
}

export async function listEvidence({ root, caseName }) {
  return (await readLines(join(caseDir(root, caseName), "evidence.jsonl")))
    .map((l, i) => {
      try {
        return JSON.parse(l);
      } catch {
        throw new Error(`evidence.jsonl line ${i + 1} is not valid JSON (case ${caseName})`);
      }
    })
    .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
}

export async function saveEvidence({ root, caseName, ...item }) {
  return (await saveEvidenceBatch({ root, caseName, items: [item] }))[0];
}

// Save several items as one unit: validate all first, write all artifacts, then append all log lines
// in one write. On a failure before the append, written artifacts are removed and nothing is logged.
export async function saveEvidenceBatch({ root, caseName, items }) {
  const dir = caseDir(root, caseName);
  const prepared = items.map(({ source, kind, summary, content, ext = "txt" }) => {
    if (!source || !summary) throw new Error("source and summary are required");
    if (!EXT_RE.test(ext)) throw new Error(`invalid ext: ${ext}`);
    const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content ?? ""), "utf8");
    return { source, kind, summary, ext, buf };
  });

  const prev = locks.get(dir) ?? Promise.resolve();
  const run = prev.catch(() => {}).then(async () => {
    await mkdir(join(dir, "artifacts"), { recursive: true });
    await mkdir(join(dir, "ids"), { recursive: true });
    const log = join(dir, "evidence.jsonl");
    let next = (await readLines(log)).length + 1;
    const written = [];
    const evs = [];
    try {
      for (const it of prepared) {
        const id = await claimId(dir, next);
        next = Number(id.slice(1)) + 1;
        const path = `artifacts/${id}.${it.ext}`;
        await writeFile(join(dir, path), it.buf);
        written.push(join(dir, path));
        evs.push({
          id,
          case: caseName,
          source: it.source,
          kind: it.kind,
          summary: it.summary,
          sha256: createHash("sha256").update(it.buf).digest("hex"),
          path,
          bytes: it.buf.length,
          fetched_at: new Date().toISOString(),
        });
      }
    } catch (e) {
      await Promise.all(written.map((f) => rm(f, { force: true })));
      throw e;
    }
    await appendFile(log, evs.map((ev) => JSON.stringify(ev) + "\n").join(""));
    return evs;
  });
  locks.set(dir, run);
  return run;
}
