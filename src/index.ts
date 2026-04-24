#!/usr/bin/env node
/**
 * DealDesk MCP server — entry point.
 *
 * Registers five DealDesk tools on a stdio MCP transport so any
 * MCP-compatible client (Claude Desktop, ChatGPT Desktop, Cursor) can
 * call them directly.
 *
 * Phase 0 stub: tools are registered with real input schemas but
 * return structured "not yet implemented" responses. End-to-end
 * wiring ships in Phase 1 Week 1 of the Growth Playbook.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

import { createDealDeskClient } from "./client.js";
import { abstractLeaseTool } from "./tools/abstract_lease.js";
import { draftLoiTool } from "./tools/draft_loi.js";
import { pipelineStatusTool } from "./tools/pipeline_status.js";
import { compsSearchTool } from "./tools/comps_search.js";
import { spaceReportTool } from "./tools/space_report.js";
import type { ToolDefinition } from "./tools/types.js";

const SERVER_NAME = "dealdesk-mcp";
const SERVER_VERSION = "0.1.0-stub";

/**
 * The five DealDesk tools exposed over MCP.
 * Order here determines the order shown in client tool menus.
 */
const tools: ToolDefinition[] = [
  abstractLeaseTool,
  draftLoiTool,
  pipelineStatusTool,
  compsSearchTool,
  spaceReportTool,
];

function readEnv(): {
  apiKey: string | undefined;
  apiUrl: string;
  timeoutMs: number;
  debug: boolean;
} {
  return {
    apiKey: process.env.DEALDESK_API_KEY,
    apiUrl: process.env.DEALDESK_API_URL ?? "https://api.dealdesk.com",
    timeoutMs: Number(process.env.DEALDESK_TIMEOUT_MS ?? "60000"),
    debug: process.env.DEALDESK_DEBUG === "true",
  };
}

function logStderr(message: string): void {
  // MCP servers must never write to stdout — it's the transport.
  process.stderr.write(`[${SERVER_NAME}] ${message}\n`);
}

async function main(): Promise<void> {
  const env = readEnv();

  if (!env.apiKey) {
    logStderr(
      "warning: DEALDESK_API_KEY not set. Tools will still list but any " +
        "real call will fail with an authentication error. Configure your " +
        "key in your MCP client's env block — see README for examples.",
    );
  }

  const client = createDealDeskClient({
    apiKey: env.apiKey,
    apiUrl: env.apiUrl,
    timeoutMs: env.timeoutMs,
    debug: env.debug,
  });

  const server = new Server(
    {
      name: SERVER_NAME,
      version: SERVER_VERSION,
    },
    {
      capabilities: {
        tools: {},
      },
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
    })),
  }));

  server.setRequestHandler(
    CallToolRequestSchema,
    async (request: {
      params: { name: string; arguments?: Record<string, unknown> };
    }) => {
      const tool = tools.find((t) => t.name === request.params.name);
    if (!tool) {
      return {
        content: [
          {
            type: "text",
            text: `Unknown tool: ${request.params.name}`,
          },
        ],
        isError: true,
      };
    }

    try {
      return await tool.handler(request.params.arguments ?? {}, {
        client,
        debug: env.debug,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Unknown error in tool handler.";
      if (env.debug) logStderr(`tool ${tool.name} failed: ${message}`);
      return {
        content: [
          {
            type: "text",
            text: `DealDesk tool ${tool.name} failed: ${message}`,
          },
        ],
        isError: true,
      };
    }
    },
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);

  logStderr(
    `${SERVER_NAME} v${SERVER_VERSION} ready. ${tools.length} tools registered. ` +
      `API: ${env.apiUrl}`,
  );
}

main().catch((err) => {
  logStderr(`fatal: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
