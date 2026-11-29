import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const serverPath = join(dirname(fileURLToPath(import.meta.url)), "..", "server", "index.mjs");

async function connect(extraEnv = {}) {
  const tmp = await mkdtemp(join(tmpdir(), "osint-"));
  const client = new Client({ name: "test", version: "0" });
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: [serverPath], env: { ...process.env, OSINT_ROOT: tmp, ...extraEnv } })
  );
  return { client, tmp };
}
const parse = (r) => JSON.parse(r.content[0].text);

test("lists the tools", async () => {
  const { client } = await connect();
  try {
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    assert.deepEqual(names, [
      "cert_search",
      "dns_lookup",
      "evidence_list",
      "evidence_save",
      "geocode",
      "github_code_search",
      "map_capture",
      "page_capture",
      "rdap_lookup",
      "report_build",
      "wayback_snapshots",
    ]);
  } finally {
    await client.close();
  }
});

test("save then report round-trip", async () => {
  const { client, tmp } = await connect();
  try {
    const saved = await client.callTool({
      name: "evidence_save",
      arguments: { case: "t1", source: "https://example.com", kind: "page", summary: "home", content: "hi" },
    });
    assert.ok(!saved.isError);
    const { id } = parse(saved);
    const rep = await client.callTool({
      name: "report_build",
      arguments: { case: "t1", title: "T", findings: [{ text: "x", evidence: [id] }], covered: ["web"] },
    });
    assert.ok(!rep.isError, rep.content?.[0]?.text);
    await access(join(tmp, "osint-cases", "t1", "report.md"));
  } finally {
    await client.close();
  }
});

test("bad case name returns isError", async () => {
  const { client } = await connect();
  try {
    const r = await client.callTool({
      name: "evidence_save",
      arguments: { case: "../x", source: "s", kind: "k", summary: "s", content: "c" },
    });
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /invalid case name/);
  } finally {
    await client.close();
  }
});

test("lookup tools reject bad input without network", async () => {
  const { client } = await connect();
  try {
    const a = await client.callTool({ name: "cert_search", arguments: { case: "t2", domain: "https://x" } });
    assert.equal(a.isError, true);
    assert.match(a.content[0].text, /invalid domain/);
    const b = await client.callTool({ name: "dns_lookup", arguments: { case: "../x", domain: "example.com" } });
    assert.equal(b.isError, true);
    assert.match(b.content[0].text, /invalid case name/);
    const c = await client.callTool({ name: "wayback_snapshots", arguments: { case: "t2", url: "ftp://x.test" } });
    assert.equal(c.isError, true);
    assert.match(c.content[0].text, /invalid url/);
    const list = await client.callTool({ name: "evidence_list", arguments: { case: "t2" } });
    assert.deepEqual(JSON.parse(list.content[0].text), []);
  } finally {
    await client.close();
  }
});

test("capture tools reject private targets without a browser", async () => {
  const { client } = await connect();
  try {
    const r = await client.callTool({ name: "page_capture", arguments: { case: "t3", url: "http://127.0.0.1/" } });
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /blocked private address/);
    const m = await client.callTool({ name: "map_capture", arguments: { case: "t3", url: "file:///etc/passwd" } });
    assert.equal(m.isError, true);
    assert.match(m.content[0].text, /invalid url/);
    const g = await client.callTool({ name: "geocode", arguments: { case: "t3", query: "" } });
    assert.equal(g.isError, true);
    assert.match(g.content[0].text, /invalid query/);
    const list = await client.callTool({ name: "evidence_list", arguments: { case: "t3" } });
    assert.deepEqual(JSON.parse(list.content[0].text), []);
  } finally {
    await client.close();
  }
});

test("exposure tool refuses without owner confirmation, and needs a token", async () => {
  const { client } = await connect({ GITHUB_TOKEN: "", GH_TOKEN: "" });
  try {
    const a = await client.callTool({ name: "github_code_search", arguments: { case: "t4", target: "example.com", owner_confirmed: false } });
    assert.equal(a.isError, true);
    assert.match(a.content[0].text, /only runs on targets you own/);
    const b = await client.callTool({ name: "github_code_search", arguments: { case: "t4", target: "example.com", owner_confirmed: true } });
    assert.equal(b.isError, true);
    assert.match(b.content[0].text, /needs a GitHub token/);
    const list = await client.callTool({ name: "evidence_list", arguments: { case: "t4" } });
    assert.deepEqual(JSON.parse(list.content[0].text), []);
  } finally {
    await client.close();
  }
});
