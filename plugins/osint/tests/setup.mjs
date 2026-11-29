// Loaded with --import: give each test process its own temp root and remove it on exit,
// so mkdtemp(tmpdir()) in tests (and spawned servers, which inherit TMPDIR) leave nothing behind.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = mkdtempSync(join(tmpdir(), "osint-test-run-"));
process.env.TMPDIR = root;
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
