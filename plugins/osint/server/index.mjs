#!/usr/bin/env node
// OSINT MCP server (stdio). Case root: $OSINT_ROOT or the current directory.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { saveEvidence, listEvidence, assertCaseName } from "./evidence.mjs";
import { dnsLookup, rdapLookup, certSearch, waybackSnapshots } from "./domain.mjs";
import { buildReport } from "./report.mjs";

const root = () => process.env.OSINT_ROOT || process.cwd();
const caseArg = z.string().describe("Case name: lowercase letters, digits, hyphens (e.g. acme-domains)");

function wrap(fn) {
  return async (args) => {
    try {
      return { content: [{ type: "text", text: JSON.stringify(await fn(args), null, 2) }] };
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: String(e?.message ?? e) }] };
    }
  };
}

const server = new McpServer({ name: "osint", version: "0.1.0" });

server.registerTool(
  "evidence_save",
  {
    description: "Save one piece of evidence (raw response, page text, notes) to a case. Returns its id, sha256 and path.",
    inputSchema: {
      case: caseArg,
      source: z.string().describe("Source URL or query the content came from"),
      kind: z.string().describe("Kind of evidence, e.g. dns, cert, rdap, page, note"),
      summary: z.string().describe("One-line summary of what this evidence shows"),
      content: z.string().describe("Raw content to store"),
      ext: z.string().optional().describe("Artifact file extension (default txt)"),
    },
  },
  wrap(({ case: caseName, ...rest }) => saveEvidence({ root: root(), caseName, ...rest }))
);

server.registerTool(
  "evidence_list",
  { description: "List all evidence saved in a case.", inputSchema: { case: caseArg } },
  wrap(({ case: caseName }) => listEvidence({ root: root(), caseName }))
);

server.registerTool(
  "report_build",
  {
    description:
      "Write <case>/report.md. Every finding must cite evidence ids from evidence_save; state what was covered and what is uncertain.",
    inputSchema: {
      case: caseArg,
      title: z.string(),
      findings: z.array(z.object({ text: z.string(), evidence: z.array(z.string()) })),
      covered: z.array(z.string()),
      uncertain: z.array(z.string()).optional(),
    },
  },
  wrap(async ({ case: caseName, ...rest }) => {
    const { path } = await buildReport({ root: root(), caseName, ...rest });
    return { path };
  })
);

// Lookup tools: validate the case first, run the lookup, save the raw response as evidence,
// return the parsed result without raw. A failed lookup saves nothing.
function lookupTool(name, description, inputSchema, run) {
  server.registerTool(
    name,
    { description, inputSchema: { case: caseArg, ...inputSchema } },
    wrap(async ({ case: caseName, ...args }) => {
      assertCaseName(caseName);
      const { result, source, kind, summary } = await run(args);
      const { raw, ...shown } = result;
      const ev = await saveEvidence({ root: root(), caseName, source, kind, summary, content: raw, ext: "json" });
      return { ...shown, evidence_id: ev.id };
    })
  );
}

const domainArg = { domain: z.string().describe("Bare domain name, e.g. example.com") };

lookupTool("dns_lookup", "Passive DNS lookup (A, AAAA, CNAME, MX, NS, TXT, SOA) via the system resolver. Saves the records as evidence.", domainArg, async ({ domain }) => {
  const result = await dnsLookup({ domain });
  const n = Object.values(result.records).reduce((a, v) => a + (Array.isArray(v) ? v.length : v ? 1 : 0), 0);
  return {
    result,
    source: `dns:${result.domain}`,
    kind: "dns",
    summary: result.nxdomain ? `dns: ${result.domain} does not exist (NXDOMAIN)` : `dns: ${n} records for ${result.domain}`,
  };
});

lookupTool("rdap_lookup", "Registration data from rdap.org: registrar, status, key dates, nameservers. Never returns registrant or contact details. Saves the raw RDAP response as evidence.", domainArg, async ({ domain }) => {
  const result = await rdapLookup({ domain });
  return {
    result,
    source: `https://rdap.org/domain/${result.domain}`,
    kind: "rdap",
    summary: `rdap: ${result.domain} registrar ${result.registrar ?? "unknown"}, registered ${result.events.registration ?? "unknown"}`,
  };
});

lookupTool("cert_search", "Certificate transparency search on crt.sh: hostnames that appear in certificates for a domain and its subdomains (not proof a host is live). Saves the raw response as evidence.", domainArg, async ({ domain }) => {
  const result = await certSearch({ domain });
  return {
    result,
    source: `https://crt.sh/?q=%25.${result.domain}&output=json`,
    kind: "cert",
    summary: `crt.sh: ${result.certificates} certificates, ${result.names.length}${result.truncated ? "+" : ""} names for ${result.domain}`,
  };
});

lookupTool(
  "wayback_snapshots",
  "Wayback Machine captures of a domain or http(s) URL (CDX API, de-duplicated by content). Saves the raw response as evidence.",
  {
    url: z.string().describe("Domain or http(s) URL"),
    limit: z.number().int().min(1).max(1000).optional().describe("Max snapshots (default 50)"),
  },
  async ({ url, limit }) => {
    const result = await waybackSnapshots({ url, limit });
    return {
      result,
      source: `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(result.url)}`,
      kind: "wayback",
      summary: result.truncated
        ? `wayback: first ${result.count} captures of ${result.url} (${result.first}–${result.last}); later captures not fetched`
        : `wayback: ${result.count} snapshots of ${result.url}${result.count ? ` (${result.first}–${result.last})` : ""}`,
    };
  }
);

await server.connect(new StdioServerTransport());
