import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, cp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const pluginDir = join(dirname(fileURLToPath(import.meta.url)), "..");

test(".mcp.json server starts from a copy with no node_modules", async () => {
  const mcp = JSON.parse(await readFile(join(pluginDir, ".mcp.json"), "utf8")).mcpServers.osint;
  const copy = await mkdtemp(join(tmpdir(), "osint-install-"));
  await cp(join(pluginDir, "dist"), join(copy, "dist"), { recursive: true });
  await cp(join(pluginDir, ".mcp.json"), join(copy, ".mcp.json"));
  const args = mcp.args.map((a) => a.replace("${CLAUDE_PLUGIN_ROOT}", copy));
  const client = new Client({ name: "t", version: "0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args, cwd: copy, env: { ...process.env, OSINT_ROOT: copy } }));
  try {
    assert.equal((await client.listTools()).tools.length, 10);
  } finally {
    await client.close();
  }
});
