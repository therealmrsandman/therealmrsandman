// Builds <case>/report.md: every finding cites evidence; Covered + Uncertain sections.
import { writeFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { caseDir, listEvidence } from "./evidence.mjs";

// Escape backslashes first, so input like "a\\|b" cannot cancel the escape we add before "|" or "[".
const cell = (s) => String(s ?? "").replace(/\r\n|\r|\n/g, " ").replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
const line = (s) => String(s ?? "").replace(/\r\n|\r|\n/g, " ");

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

export async function buildReport({ root, caseName, title, findings = [], covered = [], uncertain = [] }) {
  const dir = caseDir(root, caseName);
  const evidence = await listEvidence({ root, caseName });
  if (!evidence.length && !(await exists(dir))) throw new Error(`case not found: ${caseName}`);
  if (!findings.length) throw new Error("report needs at least one finding");

  const byId = new Map(evidence.map((e) => [e.id, e]));
  const cited = new Set();
  findings.forEach((f, i) => {
    if (!f.evidence?.length) throw new Error(`finding ${i + 1} has no evidence`);
    for (const id of f.evidence) {
      if (!byId.has(id)) throw new Error(`unknown evidence id: ${id}`);
      cited.add(id);
    }
  });

  const bullets = (xs) => (xs.length ? xs.map((x) => `- ${line(x)}`).join("\n") : "- None stated.");
  const rows = evidence
    .filter((e) => cited.has(e.id))
    .map((e) => `| ${e.id} | ${cell(e.kind)} | ${cell(e.source)} | ${e.fetched_at} | ${e.sha256.slice(0, 12)} | ${cell(e.summary)} |`);

  const markdown = [
    `# ${line(title)}`,
    "",
    `Case: ${caseName} · Generated: ${new Date().toISOString()}`,
    "",
    "## Findings",
    "",
    // Escape "[" in finding text so only the checked citations appended here look like citations.
    ...findings.map((f, i) => `${i + 1}. ${line(f.text).replace(/\\/g, "\\\\").replace(/\[/g, "\\[")} ${f.evidence.map((id) => `[${id}]`).join("")}`),
    "",
    "## Covered",
    "",
    bullets(covered),
    "",
    "## Uncertain",
    "",
    bullets(uncertain),
    "",
    "## Evidence",
    "",
    "| id | kind | source | fetched_at | sha256 (12) | summary |",
    "|---|---|---|---|---|---|",
    ...rows,
    "",
  ].join("\n");

  const path = join(dir, "report.md");
  await writeFile(path, markdown);
  return { path, markdown };
}
