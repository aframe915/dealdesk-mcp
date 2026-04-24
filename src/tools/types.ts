/**
 * Shared types for DealDesk MCP tool definitions.
 */
import type { DealDeskClient } from "../client.js";

export interface ToolContext {
  client: DealDeskClient;
  debug: boolean;
}

export interface ToolResult {
  content: Array<{
    type: "text";
    text: string;
  }>;
  isError?: boolean;
}

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
  handler: (
    args: Record<string, unknown>,
    ctx: ToolContext,
  ) => Promise<ToolResult>;
}

/**
 * Standard stub response for tools that are scaffolded but not yet
 * wired to the DealDesk API. Phase 1 implementations replace this.
 */
export function stubResponse(
  toolName: string,
  targetWeek: string,
  receivedArgs: Record<string, unknown>,
): ToolResult {
  const body = {
    status: "not_yet_implemented",
    tool: toolName,
    ships_in: targetWeek,
    received_arguments: receivedArgs,
    note:
      "The DealDesk MCP server is currently a Phase 0 stub. This tool " +
      "is registered with its real input schema but does not yet call " +
      "the DealDesk API. End-to-end implementation is tracked at " +
      "https://github.com/aframe915/dealdesk-mcp/issues.",
  };
  return {
    content: [{ type: "text", text: JSON.stringify(body, null, 2) }],
  };
}
