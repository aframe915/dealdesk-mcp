import type { ToolDefinition, ToolResult } from "./types.js";
import {
  DealDeskAuthError,
  DealDeskError,
  DealDeskRateLimitError,
  DealDeskTimeoutError,
} from "../client.js";

/**
 * comps_search - query DealDesk's curated listing-comps index.
 *
 * Defaults to firm-scoped comps (the broker's own book). Setting
 * `marketplace: true` hits the anonymized cross-firm marketplace feed.
 * Either way this is a read-only GET against:
 *   GET /api/v1/comps              (firm-scoped)
 *   GET /api/v1/comps/marketplace  (anonymized, shared pool)
 *
 * The tool exposes a friendly schema (metro / asset_class / size_range_sf
 * / since) and translates it to the backend's wire params
 * (market / property_type / sf_min|sf_max / date_from). Keeps the MCP
 * surface stable even if the REST layer evolves.
 */

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;

type AssetClass =
  | "office"
  | "industrial"
  | "retail"
  | "flex"
  | "medical"
  | "multifamily";

type DealType = "lease" | "sale" | "sublease" | "any";

interface CompsSearchArgs {
  metro: string;
  submarket?: string;
  asset_class?: AssetClass;
  deal_type?: DealType;
  size_range_sf?: { min?: number; max?: number };
  psf_range?: { min?: number; max?: number };
  since?: string;
  until?: string;
  q?: string;
  marketplace?: boolean;
  limit?: number;
  cursor?: string;
}

interface CompRecord {
  id: string;
  deal_type?: string | null;
  property_type?: string | null;
  property_address?: string | null;
  market?: string | null;
  submarket?: string | null;
  tenant_name?: string | null;
  landlord_name?: string | null;
  premises_sf?: number | null;
  base_rent_psf?: number | null;
  base_rent_initial?: number | null;
  lease_term_months?: number | null;
  commencement_date?: string | null;
  execution_date?: string | null;
  transaction_date?: string | null;
  expense_structure?: string | null;
  ti_allowance?: number | null;
  free_rent_months?: number | null;
  notes?: string | null;
}

interface CompsListResponse {
  data: CompRecord[];
  next_cursor: string | null;
  has_more: boolean;
}

export const compsSearchTool: ToolDefinition = {
  name: "comps_search",
  description:
    "Search DealDesk's curated CRE listing-comps index. Returns recent " +
    "lease and sale comps filtered by metro, submarket, asset class, size, " +
    "and date. Use whenever the user asks 'what are the comps for', 'find " +
    "comparable deals', 'what\u0027s the market rent in', or similar. Defaults " +
    "to the broker\u0027s own firm book; pass marketplace=true for the " +
    "anonymized cross-firm feed.",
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
        description: "Limit to a specific transaction type.",
      },
      size_range_sf: {
        type: "object",
        properties: {
          min: { type: "integer", minimum: 0 },
          max: { type: "integer", minimum: 0 },
        },
        additionalProperties: false,
        description: "Rentable square feet range.",
      },
      psf_range: {
        type: "object",
        properties: {
          min: { type: "number", minimum: 0 },
          max: { type: "number", minimum: 0 },
        },
        additionalProperties: false,
        description:
          "Rent PSF range (annual USD/SF). Applied to base_rent_psf.",
      },
      since: {
        type: "string",
        format: "date",
        description: "Only return comps with transaction date on or after.",
      },
      until: {
        type: "string",
        format: "date",
        description: "Only return comps with transaction date on or before.",
      },
      q: {
        type: "string",
        description:
          "Free-text search across tenant, landlord, and property address.",
      },
      marketplace: {
        type: "boolean",
        default: false,
        description:
          "If true, query the anonymized cross-firm marketplace feed " +
          "instead of the broker\u0027s own book.",
      },
      limit: {
        type: "integer",
        minimum: 1,
        maximum: MAX_LIMIT,
        default: DEFAULT_LIMIT,
        description: `Max comps to return per call (default ${DEFAULT_LIMIT}, cap ${MAX_LIMIT}).`,
      },
      cursor: {
        type: "string",
        description:
          "Opaque pagination cursor returned by a previous call. Omit on " +
          "the first page.",
      },
    },
    required: ["metro"],
    additionalProperties: false,
  },
  async handler(rawArgs, ctx): Promise<ToolResult> {
    const args = rawArgs as unknown as CompsSearchArgs;
    const limit = Math.min(args.limit ?? DEFAULT_LIMIT, MAX_LIMIT);
    const path = args.marketplace
      ? "/api/v1/comps/marketplace"
      : "/api/v1/comps";

    const query: Record<string, string | number> = {
      market: args.metro,
      limit,
    };
    if (args.submarket) query.submarket = args.submarket;
    if (args.asset_class) query.property_type = args.asset_class;
    if (args.deal_type && args.deal_type !== "any") {
      query.deal_type = args.deal_type;
    }
    if (args.size_range_sf?.min != null) query.sf_min = args.size_range_sf.min;
    if (args.size_range_sf?.max != null) query.sf_max = args.size_range_sf.max;
    if (args.psf_range?.min != null) query.psf_min = args.psf_range.min;
    if (args.psf_range?.max != null) query.psf_max = args.psf_range.max;
    if (args.since) query.date_from = args.since;
    if (args.until) query.date_to = args.until;
    if (args.q) query.q = args.q;
    if (args.cursor) query.cursor = args.cursor;

    let resp: CompsListResponse;
    try {
      resp = await ctx.client.get<CompsListResponse>(path, query);
    } catch (err) {
      return errorResult("comps_search", err);
    }

    return {
      content: [
        {
          type: "text",
          text: formatComps(resp, args),
        },
      ],
    };
  },
};

function formatComps(resp: CompsListResponse, args: CompsSearchArgs): string {
  const { data, next_cursor, has_more } = resp;
  const lines: string[] = [];
  const scope = args.marketplace ? "marketplace (cross-firm)" : "firm book";
  lines.push(
    `Comps in ${args.metro}${args.submarket ? ` / ${args.submarket}` : ""} - ${scope}`,
  );
  if (args.asset_class) lines.push(`Asset class: ${args.asset_class}`);
  if (args.deal_type && args.deal_type !== "any") {
    lines.push(`Deal type: ${args.deal_type}`);
  }
  if (args.since || args.until) {
    lines.push(
      `Date window: ${args.since ?? "..."} to ${args.until ?? "today"}`,
    );
  }
  lines.push(`Returned: ${data.length} comp${data.length === 1 ? "" : "s"}`);

  if (data.length === 0) {
    lines.push("", "No comps match those filters yet.");
    return lines.join("\n");
  }

  lines.push("");
  data.forEach((c, i) => {
    lines.push(formatComp(i + 1, c));
  });

  if (has_more && next_cursor) {
    lines.push("");
    lines.push(
      `More comps available. Pass cursor="${next_cursor}" on the next call.`,
    );
  }

  return lines.join("\n");
}

function formatComp(idx: number, c: CompRecord): string {
  const parts: string[] = [];
  const title = c.property_address ?? c.tenant_name ?? c.id;
  const type = c.deal_type ? ` (${c.deal_type})` : "";
  parts.push(`${idx}. ${title}${type}`);

  const sub: string[] = [];
  if (c.submarket) sub.push(c.submarket);
  if (c.property_type) sub.push(c.property_type);
  if (sub.length) parts.push(`   ${sub.join(" \u00b7 ")}`);

  const econ: string[] = [];
  if (c.premises_sf != null) econ.push(`${formatSf(c.premises_sf)}`);
  if (c.base_rent_psf != null) econ.push(`$${c.base_rent_psf.toFixed(2)}/SF`);
  if (c.lease_term_months != null) econ.push(`${c.lease_term_months}-mo term`);
  if (c.expense_structure) econ.push(c.expense_structure);
  if (econ.length) parts.push(`   ${econ.join(" \u00b7 ")}`);

  const parties: string[] = [];
  if (c.tenant_name && c.property_address) parties.push(`Tenant: ${c.tenant_name}`);
  if (c.landlord_name) parties.push(`Landlord: ${c.landlord_name}`);
  if (parties.length) parts.push(`   ${parties.join(" \u00b7 ")}`);

  const dateStr =
    c.transaction_date ?? c.execution_date ?? c.commencement_date ?? null;
  if (dateStr) parts.push(`   Dated: ${dateStr}`);

  return parts.join("\n");
}

function formatSf(sf: number): string {
  if (sf >= 1_000_000) return `${(sf / 1_000_000).toFixed(2)}M sf`;
  if (sf >= 10_000) return `${Math.round(sf / 1_000)}K sf`;
  return `${sf.toLocaleString()} sf`;
}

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
