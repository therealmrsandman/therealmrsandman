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
