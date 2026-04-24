import { stubResponse, type ToolDefinition } from "./types.js";

/**
 * pipeline_status — read the authenticated broker's deal pipeline.
 *
 * Returns deals grouped by stage with next-action flags. Requires a
 * DealDesk API key with broker scope. Target ship: Phase 1 Week 2.
 */
export const pipelineStatusTool: ToolDefinition = {
  name: "pipeline_status",
  description:
    "Read the authenticated DealDesk broker's deal pipeline. Returns deals " +
    "grouped by stage (prospecting, loi, negotiation, diligence, closing, " +
    "closed) with next-action flags and aging. Use whenever the user asks " +
    "'what's in my pipeline', 'what deals are in review', 'what needs my " +
    "attention today', or similar.",
  inputSchema: {
    type: "object",
    properties: {
      stage: {
        type: "string",
        enum: [
          "all",
          "prospecting",
          "loi",
          "negotiation",
          "diligence",
          "closing",
          "closed",
          "lost",
        ],
        default: "all",
        description: "Filter to a specific pipeline stage.",
      },
      needs_attention: {
        type: "boolean",
        default: false,
        description:
          "If true, only return deals flagged as requiring broker action " +
          "in the next 48 hours.",
      },
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 200,
        default: 50,
        description: "Maximum number of deals to return.",
      },
      since: {
        type: "string",
        format: "date-time",
        description:
          "ISO 8601 timestamp. If present, only return deals updated after " +
          "this time.",
      },
    },
    additionalProperties: false,
  },
  async handler(args, _ctx) {
    return stubResponse("pipeline_status", "Phase 1 Week 2", args);
  },
};
