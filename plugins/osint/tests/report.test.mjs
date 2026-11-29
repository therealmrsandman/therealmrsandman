import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { saveEvidence, caseDir } from "../server/evidence.mjs";
import { buildReport } from "../server/report.mjs";

async function seeded(summary = "first") {
  const root = await mkdtemp(join(tmpdir(), "osint-"));
  await saveEvidence({ root, caseName: "c1", source: "https://a.test", kind: "page", summary, content: "a" });
  await saveEvidence({ root, caseName: "c1", source: "https://b.test", kind: "dns", summary: "second", content: "b" });
  return root;
}
const args = (root, over = {}) => ({
  root,
  caseName: "c1",
  title: "T",
  findings: [{ text: "A is B", evidence: ["e0001"] }],
  covered: ["dns"],
  uncertain: ["ownership"],
  ...over,
});

test("renders findings with citations and sections in order", async () => {
  const root = await seeded();
  const { path, markdown } = await buildReport(args(root));
  assert.match(markdown, /\[e0001\]/);
  const idx = ["## Findings", "## Covered", "## Uncertain", "## Evidence"].map((h) => markdown.indexOf(h));
  assert.ok(idx.every((i) => i >= 0));
  assert.deepEqual([...idx].sort((a, b) => a - b), idx);
  assert.equal(await readFile(path, "utf8"), markdown);
});

test("rejects finding with no evidence", async () => {
  const root = await seeded();
  await assert.rejects(buildReport(args(root, { findings: [{ text: "x", evidence: [] }] })), /finding 1 has no evidence/);
  await assert.rejects(access(join(caseDir(root, "c1"), "report.md")));
});

test("rejects unknown evidence id", async () => {
  const root = await seeded();
  await assert.rejects(buildReport(args(root, { findings: [{ text: "x", evidence: ["e0099"] }] })), /unknown evidence id: e0099/);
});

test("missing case", async () => {
  const root = await seeded();
  await assert.rejects(buildReport(args(root, { caseName: "ghost" })), /case not found: ghost/);
});

test("escapes pipes and newlines in table cells", async () => {
  const root = await seeded("a|b\nc");
  const { markdown } = await buildReport(args(root));
  assert.ok(markdown.includes("a\\|b c"));
});

test('empty uncertain renders "None stated."', async () => {
  const root = await seeded();
  const { markdown } = await buildReport(args(root, { uncertain: [] }));
  assert.match(markdown, /## Uncertain\n\n- None stated\./);
});

test("lone carriage returns cannot break table rows or headings", async () => {
  const root = await seeded("line1\rline2 | x");
  const { markdown } = await buildReport(args(root, { title: "T\r## Evidence" }));
  assert.ok(!markdown.includes("\r"));
  assert.equal(markdown.split("\n").filter((l) => l === "## Evidence").length, 1);
});

test("unknown evidence id writes no report", async () => {
  const root = await seeded();
  await assert.rejects(buildReport(args(root, { findings: [{ text: "x", evidence: ["e0099"] }] })));
  await assert.rejects(access(join(caseDir(root, "c1"), "report.md")));
});

test("finding text cannot carry unchecked citations", async () => {
  const root = await seeded();
  const { markdown } = await buildReport(args(root, { findings: [{ text: "X owns Y [e0042]", evidence: ["e0001"] }] }));
  assert.ok(markdown.includes("X owns Y \\[e0042] [e0001]"));
});

test("backslashes in input cannot undo the escaping", async () => {
  const root = await seeded("a\\|b");
  const { markdown } = await buildReport(args(root, { findings: [{ text: "x \\[e0042]", evidence: ["e0001"] }] }));
  assert.ok(markdown.includes("| a\\\\\\|b |"), "table cell");
  assert.ok(markdown.includes("x \\\\\\[e0042] [e0001]"), "finding");
});
