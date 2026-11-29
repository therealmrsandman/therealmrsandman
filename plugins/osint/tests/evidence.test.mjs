import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { saveEvidence, listEvidence, caseDir } from "../server/evidence.mjs";

const tmp = () => mkdtemp(join(tmpdir(), "osint-"));
const base = { source: "https://example.com", kind: "page", summary: "s" };

test("saves first item as e0001 with hash and artifact", async () => {
  const root = await tmp();
  const ev = await saveEvidence({ root, caseName: "c1", ...base, content: "hello" });
  assert.equal(ev.id, "e0001");
  assert.equal(ev.sha256, "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
  assert.equal(ev.bytes, 5);
  assert.equal(await readFile(join(caseDir(root, "c1"), ev.path), "utf8"), "hello");
});

test("ids are sequential and listEvidence returns them in order", async () => {
  const root = await tmp();
  for (let i = 0; i < 3; i++) await saveEvidence({ root, caseName: "c1", ...base, content: String(i) });
  const ids = (await listEvidence({ root, caseName: "c1" })).map((e) => e.id);
  assert.deepEqual(ids, ["e0001", "e0002", "e0003"]);
});

test("rejects bad case names before writing", async () => {
  const root = await tmp();
  for (const caseName of ["../x", "a/b", "X", "", "-a"]) {
    await assert.rejects(saveEvidence({ root, caseName, ...base, content: "x" }), /invalid case name/);
  }
  await assert.rejects(access(join(root, "osint-cases")));
});

test("concurrent saves get distinct ids", async () => {
  const root = await tmp();
  const evs = await Promise.all(
    Array.from({ length: 10 }, (_, i) => saveEvidence({ root, caseName: "c1", ...base, content: String(i) }))
  );
  assert.equal(new Set(evs.map((e) => e.id)).size, 10);
  const lines = (await readFile(join(caseDir(root, "c1"), "evidence.jsonl"), "utf8")).trim().split("\n");
  assert.equal(lines.length, 10);
  lines.forEach((l) => JSON.parse(l));
});

test("listEvidence on missing case returns []", async () => {
  assert.deepEqual(await listEvidence({ root: await tmp(), caseName: "nope" }), []);
});

test("rejects empty source or summary", async () => {
  const root = await tmp();
  await assert.rejects(saveEvidence({ root, caseName: "c1", ...base, source: "", content: "x" }), /source and summary are required/);
  await assert.rejects(saveEvidence({ root, caseName: "c1", ...base, summary: "", content: "x" }), /source and summary are required/);
});

test("saves from two processes get distinct ids and artifacts", async () => {
  const { spawn } = await import("node:child_process");
  const root = await tmp();
  const mod = new URL("../server/evidence.mjs", import.meta.url).href;
  const script = `const { saveEvidence } = await import(${JSON.stringify(mod)});
    await Promise.all(Array.from({ length: 20 }, (_, i) =>
      saveEvidence({ root: process.argv[1], caseName: "c1", source: "s", kind: "k", summary: "s", content: process.pid + "-" + i })));`;
  const run = () =>
    new Promise((res, rej) => {
      const p = spawn(process.execPath, ["--input-type=module", "-e", script, root], { stdio: "inherit" });
      p.on("exit", (c) => (c === 0 ? res() : rej(new Error("child exit " + c))));
    });
  await Promise.all([run(), run()]);
  const evs = await listEvidence({ root, caseName: "c1" });
  assert.equal(evs.length, 40);
  assert.equal(new Set(evs.map((e) => e.id)).size, 40);
  const { createHash } = await import("node:crypto");
  for (const e of evs) {
    const buf = await readFile(join(caseDir(root, "c1"), e.path));
    assert.equal(createHash("sha256").update(buf).digest("hex"), e.sha256, e.id);
  }
});

test("saveEvidenceBatch is all-or-nothing", async () => {
  const { saveEvidenceBatch } = await import("../server/evidence.mjs");
  const root = await tmp();
  await assert.rejects(
    saveEvidenceBatch({ root, caseName: "c1", items: [{ ...base, content: "a" }, { ...base, content: "b", ext: "../x" }] }),
    /invalid ext/
  );
  assert.deepEqual(await listEvidence({ root, caseName: "c1" }), []);
  const evs = await saveEvidenceBatch({ root, caseName: "c1", items: [{ ...base, content: "a" }, { ...base, content: "b", ext: "html" }] });
  assert.deepEqual(evs.map((e) => e.id), ["e0001", "e0002"]);
  assert.equal((await listEvidence({ root, caseName: "c1" })).length, 2);
});

test("a corrupt evidence line is reported by line number", async () => {
  const { appendFile } = await import("node:fs/promises");
  const root = await tmp();
  await saveEvidence({ root, caseName: "c1", ...base, content: "a" });
  await appendFile(join(caseDir(root, "c1"), "evidence.jsonl"), '{"id":"e00\n');
  await assert.rejects(listEvidence({ root, caseName: "c1" }), /evidence\.jsonl line 2 is not valid JSON/);
});
