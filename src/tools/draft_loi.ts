import type { ToolDefinition, ToolResult } from "./types.js";
import {
  DealDeskAuthError,
  DealDeskError,
  DealDeskRateLimitError,
  DealDeskTimeoutError,
} from "../client.js";

/**
 * draft_loi - generate a market-standard letter of intent.
 *
 * Given a deal_id and proposed terms, calls
 *   POST /api/v1/lois
 * which synchronously renders the LOI HTML and stores a record in the
 * `lois` table. Returns a formatted summary + the URL to view/edit the
 * LOI in DealDesk.
 *
 * Why deal_id instead of party details: the LOI template pulls
 * tenant/landlord/property from the existing deal record. This keeps
 * the MCP tool aligned with the session-auth backend at
 * /api/loi/generate and avoids duplicating validation.
 */

interface DraftLoiArgs {
  deal_id: string;
  proposed_commencement?: string;
  proposed_term_months?: number;
  proposed_rate?: number;
  rate_type?: "per_sf_annual" | "per_sf_monthly" | "total_monthly";
  proposed_ti?: number;
  proposed_free_rent?: number;
  proposed_escalation?: number;
  parking_spaces?: number;
  parking_rate?: number;
  signage_rights?: string;
  renewal_options?: string;
  expansion_rights?: string;
  exclusivity_clause?: string;
  contingencies?: string;
  additional_terms?: string;
  loi_date?: string;
  expiration_date?: string;
  include_html?: boolean;
}

interface LoiResponse {
  data: {
    id: string;
    deal_id: string;
    version: number;
    status: string;
    loi_date: string | null;
    expiration_date: string | null;
    proposed_commencement: string | null;
    proposed_term_months: number | null;
    proposed_rate: number | null;
    rate_type: string | null;
    proposed_ti: number | null;
    proposed_free_rent: number | null;
    proposed_escalation: number | null;
    generated_html: string | null;
    created_at: string;
  };
}

export const draftLoiTool: ToolDefinition = {
  name: "draft_loi",
  description:
    "Draft a market-standard commercial real estate letter of intent (LOI) " +
    "for an existing DealDesk deal. Returns the rendered LOI text plus a " +
    "link to view/edit it in DealDesk. Use whenever the user describes " +
    "proposed terms and asks to draft an LOI, write up the terms, or " +
    "generate a letter of intent.",
  inputSchema: {
    type: "object",
    properties: {
      deal_id: {
        type: "string",
        format: "uuid",
        description:
          "The DealDesk deal ID the LOI is being drafted for. Tenant, " +
          "landlord, and property details are pulled from this deal.",
      },
      proposed_commencement: {
        type: "string",
        format: "date",
        description: "Proposed lease commencement date (YYYY-MM-DD).",
      },
      proposed_term_months: {
        type: "integer",
        minimum: 1,
        description: "Initial lease term in months.",
      },
      proposed_rate: {
        type: "number",
        description: "Base rent number. Unit determined by rate_type.",
      },
      rate_type: {
        type: "string",
        enum: ["per_sf_annual", "per_sf_monthly", "total_monthly"],
        default: "per_sf_annual",
        description: "How to interpret proposed_rate.",
      },
      proposed_ti: {
        type: "number",
        description: "Tenant improvement allowance, $ per RSF.",
      },
      proposed_free_rent: {
        type: "integer",
        minimum: 0,
        description: "Months of free (abated) rent.",
      },
      proposed_escalation: {
        type: "number",
        description: "Annual escalation as a percent (e.g. 3 for 3%).",
      },
      parking_spaces: { type: "integer", minimum: 0 },
      parking_rate: {
        type: "number",
        description: "Monthly parking rate per space, USD.",
      },
      signage_rights: { type: "string" },
      renewal_options: { type: "string" },
      expansion_rights: { type: "string" },
      exclusivity_clause: { type: "string" },
      contingencies: { type: "string" },
      additional_terms: { type: "string" },
      loi_date: {
        type: "string",
        format: "date",
        description: "Date on the LOI. Defaults to today.",
      },
      expiration_date: {
        type: "string",
        format: "date",
        description: "Offer expiration date on the LOI.",
      },
      include_html: {
        type: "boolean",
        default: false,
        description:
          "If true, include the full generated HTML in the response. " +
          "Default is false; the view URL is usually enough.",
      },
    },
    required: ["deal_id"],
    additionalProperties: false,
  },
  async handler(rawArgs, ctx): Promise<ToolResult> {
    const args = rawArgs as unknown as DraftLoiArgs;
    const { include_html, ...body } = args;
    void include_html;

    let resp: LoiResponse;
    try {
      resp = await ctx.client.post<LoiResponse>("/api/v1/lois", body);
    } catch (err) {
      return errorResult("draft_loi", err);
    }

    const loi = resp.data;
    const lines: string[] = [];
    lines.push(`LOI drafted for deal ${loi.deal_id}.`);
    lines.push(`LOI ID: ${loi.id}`);
    lines.push(`Status: ${loi.status}`);
    lines.push(`Version: ${loi.version}`);
    lines.push(`View: https://dealdesk.com/deals/${loi.deal_id}/lois/${loi.id}`);

    const terms: Array<[string, unknown]> = [
      ["Commencement", loi.proposed_commencement],
      ["Term (months)", loi.proposed_term_months],
      ["Rate", loi.proposed_rate],
      ["Rate type", loi.rate_type],
      ["TI allowance ($/RSF)", loi.proposed_ti],
      ["Free rent (months)", loi.proposed_free_rent],
      ["Escalation (%)", loi.proposed_escalation],
      ["LOI date", loi.loi_date],
      ["Offer expires", loi.expiration_date],
    ];
    const kept = terms.filter(([, v]) => v !== null && v !== undefined);
    if (kept.length > 0) {
      lines.push("", "Proposed terms:");
      for (const [label, val] of kept) {
        lines.push(`- ${label}: ${String(val)}`);
      }
    }

    let text = lines.join("\n");
    if (args.include_html && loi.generated_html) {
      text += "\n\nGenerated HTML:\n" + loi.generated_html;
    } else {
      text +=
        "\n\nTip: pass include_html=true to get the full rendered HTML " +
        "back in the response.";
    }

    return { content: [{ type: "text", text }] };
  },
};

function errorResult(tool: string, err: unknown): ToolResult {
  let body: Record<string, unknown>;
  if (err instanceof DealDeskAuthError) {
    body = {
      status: "error",
      code: err.code,
      message: err.message,
      help:
        "Set DEALDESK_API_KEY in your MCP client's env block. " +
        "Generate a key at https://dealdesk.com/settings/api-keys.",
    };
  } else if (err instanceof DealDeskRateLimitError) {
    body = {
      status: "error",
      code: err.code,
      message: err.message,
      retry_after_seconds: err.retryAfterSeconds,
    };
  } else if (err instanceof DealDeskTimeoutError) {
    body = { status: "error", code: err.code, message: err.message };
  } else if (err instanceof DealDeskError) {
    body = {
      status: "error",
      code: err.code,
      http_status: err.status,
      message: err.message,
    };
  } else {
    body = {
      status: "error",
      code: "unknown",
      message: err instanceof Error ? err.message : String(err),
    };
  }
  return {
    content: [
      { type: "text", text: JSON.stringify({ tool, ...body }, null, 2) },
    ],
    isError: true,
  };
}
