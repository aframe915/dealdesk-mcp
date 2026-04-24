import { stubResponse, type ToolDefinition } from "./types.js";

/**
 * space_report — generate a branded DealDesk space report.
 *
 * Produces a property marketing PDF (hero image, specs, floor plans,
 * market context, broker contact) that a broker can send to a
 * prospective tenant or investor. Target ship: Phase 1 Week 2.
 */
export const spaceReportTool: ToolDefinition = {
  name: "space_report",
  description:
    "Generate a branded DealDesk space report — a property marketing PDF " +
    "with hero photo, specs, floor plans, market context, and broker " +
    "contact block. Use whenever the user asks to 'build a space report', " +
    "'put together a marketing package', or 'generate a property one-pager'.",
  inputSchema: {
    type: "object",
    properties: {
      property_id: {
        type: "string",
        description:
          "DealDesk property ID. Obtainable from the DealDesk dashboard " +
          "URL or the `listings_search` tool (Phase 2).",
      },
      address: {
        type: "string",
        description:
          "Fallback: street address if the property is not yet in " +
          "DealDesk. The server will attempt to match or create a draft " +
          "property record.",
      },
      template: {
        type: "string",
        enum: ["one_pager", "full_om", "tour_book"],
        default: "one_pager",
        description:
          "Output template. one_pager = single-page marketing flyer; " +
          "full_om = multi-page offering memorandum; tour_book = " +
          "walkthrough-focused deck with floor plans.",
      },
      branding: {
        type: "object",
        description:
          "Override the default broker branding. Omit to use the " +
          "authenticated broker's firm defaults.",
        properties: {
          firm_name: { type: "string" },
          logo_url: { type: "string", format: "uri" },
          accent_color: {
            type: "string",
            description: "Hex color, e.g. '#0B5FFF'.",
          },
          broker_name: { type: "string" },
          broker_email: { type: "string", format: "email" },
          broker_phone: { type: "string" },
        },
        additionalProperties: false,
      },
      include_financials: {
        type: "boolean",
        default: false,
        description:
          "If true, include asking rent, opex, and pro-forma. Default " +
          "false because most marketing pieces are sent before pricing " +
          "is disclosed.",
      },
      include_comps: {
        type: "boolean",
        default: true,
        description:
          "If true, embed a small comps table sourced from the DealDesk " +
          "listing-comps index for context.",
      },
      notes: {
        type: "string",
        description:
          "Free-form broker notes to include verbatim in the 'Highlights' " +
          "section.",
      },
    },
    additionalProperties: false,
  },
  async handler(args, _ctx) {
    return stubResponse("space_report", "Phase 1 Week 2", args);
  },
};
