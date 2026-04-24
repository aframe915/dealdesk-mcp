import { stubResponse, type ToolDefinition } from "./types.js";

/**
 * abstract_lease — flagship tool.
 *
 * Takes a lease PDF URL, returns structured key terms, rent schedule,
 * options, NNN structure, with page-level citations. Target ship:
 * Phase 1 Week 1.
 */
export const abstractLeaseTool: ToolDefinition = {
  name: "abstract_lease",
  description:
    "Abstract a commercial real estate lease PDF in ~90 seconds. Returns " +
    "key terms (tenant, landlord, premises, term, rent schedule, options, " +
    "NNN structure, TI, free rent) with page-level citations back to the " +
    "source document. Use this whenever the user provides a lease PDF URL " +
    "or asks to 'pull the key terms from this lease'.",
  inputSchema: {
    type: "object",
    properties: {
      pdf_url: {
        type: "string",
        format: "uri",
        description:
          "Publicly accessible URL of the lease PDF. The DealDesk server " +
          "will fetch and parse it. For private documents, upload via " +
          "dealdesk.com first and paste the resulting URL.",
      },
      options: {
        type: "object",
        description: "Optional extraction controls.",
        properties: {
          include_citations: {
            type: "boolean",
            default: true,
            description: "Return page/bbox citations for every field.",
          },
          fields: {
            type: "array",
            items: { type: "string" },
            description:
              "If present, only extract the named fields. Omit to run the " +
              "full 40+ field extraction.",
          },
          confidence_threshold: {
            type: "number",
            minimum: 0,
            maximum: 1,
            default: 0.7,
            description:
              "Fields below this confidence are flagged for human review.",
          },
        },
        additionalProperties: false,
      },
    },
    required: ["pdf_url"],
    additionalProperties: false,
  },
  async handler(args, _ctx) {
    return stubResponse("abstract_lease", "Phase 1 Week 1", args);
  },
};
