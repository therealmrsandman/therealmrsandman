#!/usr/bin/env node
// OSINT MCP server (stdio). Case root: $OSINT_ROOT or the current directory.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { saveEvidence, listEvidence } from "./evidence.mjs";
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

await server.connect(new StdioServerTransport());
