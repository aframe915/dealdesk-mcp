import { stubResponse, type ToolDefinition } from "./types.js";

/**
 * draft_loi — generate a market-standard letter of intent.
 *
 * Given deal params (tenant, landlord, address, size, rent, term,
 * options), returns a ready-to-send LOI in Markdown. Target ship:
 * Phase 1 Week 1.
 */
export const draftLoiTool: ToolDefinition = {
  name: "draft_loi",
  description:
    "Draft a market-standard commercial real estate letter of intent (LOI) " +
    "from deal parameters. Returns Markdown suitable for immediate review " +
    "and send. Use whenever the user describes a deal and asks to 'draft " +
    "an LOI' or 'write up the terms'.",
  inputSchema: {
    type: "object",
    properties: {
      tenant: {
        type: "object",
        description: "The prospective tenant.",
        properties: {
          name: { type: "string" },
          entity_type: {
            type: "string",
            enum: ["corporation", "llc", "partnership", "individual", "other"],
          },
          state_of_formation: { type: "string" },
        },
        required: ["name"],
      },
      landlord: {
        type: "object",
        description: "The landlord / property owner.",
        properties: {
          name: { type: "string" },
          representative: { type: "string" },
        },
        required: ["name"],
      },
      property: {
        type: "object",
        description: "The subject property and suite.",
        properties: {
          address: { type: "string" },
          suite: { type: "string" },
          rentable_sf: {
            type: "number",
            description: "Rentable square feet.",
          },
          asset_class: {
            type: "string",
            enum: ["office", "industrial", "retail", "flex", "medical", "other"],
          },
        },
        required: ["address", "rentable_sf"],
      },
      economics: {
        type: "object",
        description: "Deal economics.",
        properties: {
          base_rent_psf: {
            type: "number",
            description: "Starting base rent, $ per RSF per year.",
          },
          lease_type: {
            type: "string",
            enum: ["nnn", "modified_gross", "full_service_gross", "absolute_nnn"],
          },
          term_months: { type: "integer" },
          free_rent_months: { type: "integer" },
          ti_allowance_psf: {
            type: "number",
            description: "Tenant improvement allowance, $ per RSF.",
          },
          annual_escalation_pct: {
            type: "number",
            description: "Annual base-rent escalation, e.g. 3 for 3%.",
          },
        },
        required: ["base_rent_psf", "lease_type", "term_months"],
      },
      options: {
        type: "object",
        description: "Optional deal provisions.",
        properties: {
          renewal_options: {
            type: "array",
            items: {
              type: "object",
              properties: {
                term_months: { type: "integer" },
                rent_basis: {
                  type: "string",
                  enum: ["market", "fixed", "cpi"],
                },
              },
            },
          },
          expansion_rights: { type: "boolean" },
          rofr: { type: "boolean", description: "Right of first refusal" },
          rofo: { type: "boolean", description: "Right of first offer" },
          exclusive_use: { type: "string" },
        },
        additionalProperties: false,
      },
      tone: {
        type: "string",
        enum: ["standard", "assertive", "collaborative"],
        default: "standard",
        description: "Voice of the drafted LOI.",
      },
    },
    required: ["tenant", "landlord", "property", "economics"],
    additionalProperties: false,
  },
  async handler(args, _ctx) {
    return stubResponse("draft_loi", "Phase 1 Week 1", args);
  },
};
