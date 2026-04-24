import { stubResponse, type ToolDefinition } from "./types.js";

/**
 * comps_search — query DealDesk's curated listing-comps index.
 *
 * Returns recent CRE lease and sale comps filtered by metro, asset
 * class, size range, and date. Target ship: Phase 1 Week 2.
 */
export const compsSearchTool: ToolDefinition = {
  name: "comps_search",
  description:
    "Search DealDesk's curated CRE listing-comps index. Returns recent " +
    "lease and sale comps filtered by metro, submarket, asset class, and " +
    "size range. Use whenever the user asks 'what are the comps for', " +
    "'find me comparable deals', 'what's the market rent in', or similar.",
  inputSchema: {
    type: "object",
    properties: {
      metro: {
        type: "string",
        description:
          "US metro in the form 'City, ST' (e.g. 'Austin, TX'). Required.",
      },
      submarket: {
        type: "string",
        description:
          "Optional submarket filter (e.g. 'Chicago Loop', 'Inland Empire East').",
      },
      asset_class: {
        type: "string",
        enum: ["office", "industrial", "retail", "flex", "medical", "multifamily"],
        description: "Asset class filter.",
      },
      deal_type: {
        type: "string",
        enum: ["lease", "sale", "sublease", "any"],
        default: "any",
      },
      size_range_sf: {
        type: "object",
        properties: {
          min: { type: "integer", minimum: 0 },
          max: { type: "integer", minimum: 0 },
        },
        description: "Rentable square feet range.",
      },
      since: {
        type: "string",
        format: "date",
        description: "ISO date. Only return comps closed on or after.",
      },
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 100,
        default: 25,
      },
    },
    required: ["metro"],
    additionalProperties: false,
  },
  async handler(args, _ctx) {
    return stubResponse("comps_search", "Phase 1 Week 2", args);
  },
};
