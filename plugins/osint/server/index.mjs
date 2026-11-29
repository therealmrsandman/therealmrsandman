#!/usr/bin/env node
// OSINT MCP server (stdio). Case root: $OSINT_ROOT or the current directory.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { saveEvidence, saveEvidenceBatch, listEvidence, assertCaseName } from "./evidence.mjs";
import { dnsLookup, rdapLookup, certSearch, waybackSnapshots } from "./domain.mjs";
import { buildReport } from "./report.mjs";
import { capturePage } from "./capture.mjs";
import { geocode } from "./places.mjs";
import { codeSearch, normalizeTarget } from "./exposure.mjs";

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

lookupTool(
  "geocode",
  "Find places (cities, landmarks, buildings, features) via OpenStreetMap Nominatim, max 5 results. Places only: never a private individual's home. Saves the raw response as evidence.",
  {
    query: z.string().describe("Place name or description, e.g. 'Amsterdam Centraal'"),
    limit: z.number().int().min(1).max(5).optional(),
  },
  async ({ query, limit }) => {
    const result = await geocode({ query, limit });
    return {
      result,
      source: `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q: result.query, format: "jsonv2" })}`,
      kind: "geocode",
      summary: `nominatim: ${result.count} results for "${result.query}"`,
    };
  }
);

// Capture tools save three evidence items (text, html, screenshot); a failed capture saves nothing.
function captureTool(name, preset, description) {
  server.registerTool(
    name,
    { description, inputSchema: { case: caseArg, url: z.string().describe("Public http(s) URL") } },
    wrap(async ({ case: caseName, url }) => {
      assertCaseName(caseName);
      const r = await capturePage({ url, preset });
      const item = (kind, content, ext, what) => ({ source: r.final_url, kind, summary: `${preset} ${what}: ${r.title || r.final_url}`, content, ext });
      const [text, html, shot] = await saveEvidenceBatch({
        root: root(),
        caseName,
        items: [item(`${preset}-text`, r.text, "txt", "text"), item(`${preset}-html`, r.html, "html", "html"), item("screenshot", r.screenshot, "png", "screenshot")],
      });
      return {
        url: r.url,
        final_url: r.final_url,
        status: r.status,
        title: r.title,
        excerpt: r.text.slice(0, 2000),
        text_truncated: r.text_truncated,
        html_truncated: r.html_truncated,
        evidence_ids: { text: text.id, html: html.id, screenshot: shot.id },
      };
    })
  );
}

captureTool(
  "page_capture",
  "page",
  "Capture a public web page with a fresh headless browser (no logins): text, HTML and full-page screenshot, saved as evidence. Refuses private addresses and pages robots.txt disallows. Needs Playwright."
);
captureTool(
  "map_capture",
  "map",
  "Capture a public map or GIS viewer URL (1600x1000 viewport, waits for tiles): text, HTML and screenshot, saved as evidence. Same refusals as page_capture. Needs Playwright."
);

server.registerTool(
  "github_code_search",
  {
    description:
      "Own-exposure check: where a domain or email the user OWNS appears in public GitHub code. Returns repo, path and link only, never file contents. Requires owner_confirmed=true and GITHUB_TOKEN. Saves the reduced result as evidence.",
    inputSchema: {
      case: caseArg,
      target: z.string().describe("Domain or email address the user owns"),
      owner_confirmed: z.boolean().describe("true only after the user confirmed they own this target"),
      per_page: z.number().int().min(1).max(50).optional(),
    },
  },
  wrap(async ({ case: caseName, target, owner_confirmed, per_page }) => {
    assertCaseName(caseName);
    if (owner_confirmed !== true)
      throw new Error(`github_code_search only runs on targets you own: set owner_confirmed after confirming the user owns ${target}`);
    const t = normalizeTarget(target);
    const result = await codeSearch({ target: t.target, token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN, perPage: per_page });
    const ev = await saveEvidence({
      root: root(),
      caseName,
      source: `https://github.com/search?type=code&q=${encodeURIComponent(`"${t.target}"`)}`,
      kind: "exposure",
      summary: `github: ${result.total_count} code matches for the stated ${t.type}`,
      content: JSON.stringify(result, null, 2),
      ext: "json",
    });
    return { ...result, evidence_id: ev.id };
  })
);

await server.connect(new StdioServerTransport());
