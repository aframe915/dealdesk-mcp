import type { ToolDefinition, ToolResult } from "./types.js";
import {
  DealDeskAuthError,
  DealDeskError,
  DealDeskRateLimitError,
  DealDeskTimeoutError,
} from "../client.js";

/**
 * pipeline_status - surface the state of the user's CRE deal pipeline.
 *
 * Two modes:
 *   - No args (or just stage filter): paginate GET /api/v1/deals and
 *     return a summary grouped by stage with counts, sf, and estimated
 *     commission totals.
 *   - deal_id: GET /api/v1/deals/{id} and return a readable detail view
 *     (stage, parties, size, rate, next action, last activity).
 *
 * Why paginate client-side: the v1 list endpoint uses cursor pagination
 * with no aggregation. Rather than add a /pipeline-summary endpoint,
 * we walk pages in the MCP server (capped so runaway pipelines don't
 * blow past the tool-call budget).
 */

const PAGE_SIZE = 100;
const MAX_PAGES = 10; // 1000 deals cap before summary stops paginating

// Pipeline stages - enforced by a DB CHECK constraint on deals.stage.
// Kept in display order so the summary reads as a funnel.
const STAGES = [
  "prospecting",
  "touring",
  "loi_out",
  "counter",
  "lease_review",
  "executed",
  "commission",
  "lost",
] as const;
type Stage = (typeof STAGES)[number];

interface DealRow {
  id: string;
  name: string | null;
  status: string | null;
  stage: Stage | null;
  deal_side: string | null;
  property_name: string | null;
  property_address: string | null;
  tenant_name: string | null;
  landlord_name: string | null;
  space_size_sf: number | null;
  lease_type: string | null;
  asking_rate: number | null;
  proposed_rate: number | null;
  lease_term_months: number | null;
  commencement_date: string | null;
  estimated_close_date: string | null;
  estimated_commission: number | null;
  next_action: string | null;
  next_action_due: string | null;
  stage_changed_at: string | null;
  last_activity_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ListResponse {
  data: DealRow[];
  next_cursor: string | null;
  has_more: boolean;
}

interface DetailResponse {
  data: DealRow;
}

interface PipelineStatusArgs {
  deal_id?: string;
  stage?: Stage;
}

export const pipelineStatusTool: ToolDefinition = {
  name: "pipeline_status",
  description:
    "Report the state of the user's CRE deal pipeline. With no arguments, " +
    "returns a by-stage summary of every active deal (count, total square " +
    "feet, total estimated commission). With a deal_id, returns detail on " +
    "that single deal (stage, parties, proposed economics, next action). " +
    "Use whenever the user asks 'how's the pipeline', 'what's the status " +
    "of deal X', or 'how many deals are in LOI'.",
  inputSchema: {
    type: "object",
    properties: {
      deal_id: {
        type: "string",
        format: "uuid",
        description:
          "If present, return detail on this single deal instead of the " +
          "pipeline summary.",
      },
      stage: {
        type: "string",
        enum: [...STAGES],
        description:
          "Optional. If present (and deal_id is not), restrict the summary " +
          "to deals currently in this stage.",
      },
    },
    additionalProperties: false,
  },
  async handler(rawArgs, ctx): Promise<ToolResult> {
    const args = rawArgs as unknown as PipelineStatusArgs;

    if (args.deal_id) {
      return detailMode(ctx, args.deal_id);
    }
    return summaryMode(ctx, args.stage);
  },
};

// ---------------------------------------------------------------

async function detailMode(
  ctx: { client: import("../client.js").DealDeskClient; debug: boolean },
  dealId: string,
): Promise<ToolResult> {
  let resp: DetailResponse;
  try {
    resp = await ctx.client.get<DetailResponse>(`/api/v1/deals/${dealId}`);
  } catch (err) {
    return errorResult("pipeline_status", err);
  }
  return { content: [{ type: "text", text: formatDeal(resp.data) }] };
}

async function summaryMode(
  ctx: { client: import("../client.js").DealDeskClient; debug: boolean },
  stageFilter: Stage | undefined,
): Promise<ToolResult> {
  const allDeals: DealRow[] = [];
  let cursor: string | null = null;
  let pages = 0;
  let truncated = false;

  try {
    while (pages < MAX_PAGES) {
      const q: Record<string, string | number> = { limit: PAGE_SIZE };
      if (cursor) q.cursor = cursor;
      const page = await ctx.client.get<ListResponse>("/api/v1/deals", q);
      allDeals.push(...page.data);
      pages += 1;
      if (!page.has_more || !page.next_cursor) break;
      cursor = page.next_cursor;
      if (pages === MAX_PAGES && page.has_more) truncated = true;
    }
  } catch (err) {
    return errorResult("pipeline_status", err);
  }

  const filtered = stageFilter
    ? allDeals.filter((d) => d.stage === stageFilter)
    : allDeals;

  return {
    content: [
      { type: "text", text: formatSummary(filtered, stageFilter, truncated) },
    ],
  };
}

// ---------------------------------------------------------------

function formatSummary(
  deals: DealRow[],
  stageFilter: Stage | undefined,
  truncated: boolean,
): string {
  if (deals.length === 0) {
    if (stageFilter) {
      return `No deals currently in stage "${stageFilter}".`;
    }
    return "Pipeline is empty - no deals found.";
  }

  // Aggregate.
  const buckets = new Map<
    string,
    { count: number; sf: number; commission: number }
  >();
  let totalSf = 0;
  let totalCommission = 0;
  for (const d of deals) {
    const stage = d.stage ?? "unstaged";
    const b = buckets.get(stage) ?? { count: 0, sf: 0, commission: 0 };
    b.count += 1;
    if (typeof d.space_size_sf === "number") {
      b.sf += d.space_size_sf;
      totalSf += d.space_size_sf;
    }
    if (typeof d.estimated_commission === "number") {
      b.commission += d.estimated_commission;
      totalCommission += d.estimated_commission;
    }
    buckets.set(stage, b);
  }

  // Emit in canonical stage order; any unknown stages go at the end.
  const lines: string[] = [];
  const headerSuffix = stageFilter ? ` (stage: ${stageFilter})` : "";
  lines.push(
    `Pipeline: ${deals.length} deal${deals.length === 1 ? "" : "s"}${headerSuffix}`,
  );
  if (truncated) {
    lines.push(
      `(hit pagination cap at ${MAX_PAGES * PAGE_SIZE} deals; totals are partial)`,
    );
  }
  lines.push("");

  const known = STAGES.filter((s) => buckets.has(s));
  const unknown = [...buckets.keys()].filter(
    (s) => !(STAGES as readonly string[]).includes(s),
  );
  for (const stage of [...known, ...unknown]) {
    const b = buckets.get(stage);
    if (!b) continue;
    lines.push(
      `- ${stage.padEnd(14)} ${String(b.count).padStart(3)} deal${
        b.count === 1 ? " " : "s"
      }  ${formatSf(b.sf).padStart(10)}  ${formatMoney(b.commission).padStart(14)} est. commission`,
    );
  }

  if (!stageFilter) {
    lines.push("");
    lines.push(
      `Totals: ${formatSf(totalSf)} sf, ${formatMoney(totalCommission)} estimated commission`,
    );
  }
  return lines.join("\n");
}

function formatDeal(d: DealRow): string {
  const lines: string[] = [];
  const title = d.name ?? d.property_name ?? d.property_address ?? d.id;
  lines.push(`Deal: ${title}`);
  lines.push(`ID: ${d.id}`);
  if (d.stage) lines.push(`Stage: ${d.stage}`);
  if (d.status) lines.push(`Status: ${d.status}`);
  if (d.deal_side) lines.push(`Side: ${d.deal_side}`);
  if (d.tenant_name) lines.push(`Tenant: ${d.tenant_name}`);
  if (d.landlord_name) lines.push(`Landlord: ${d.landlord_name}`);
  if (d.property_address) lines.push(`Property: ${d.property_address}`);
  if (d.space_size_sf != null)
    lines.push(`Size: ${d.space_size_sf.toLocaleString()} sf`);
  if (d.lease_type) lines.push(`Lease type: ${d.lease_type}`);
  if (d.proposed_rate != null)
    lines.push(`Proposed rate: $${d.proposed_rate}`);
  else if (d.asking_rate != null) lines.push(`Asking rate: $${d.asking_rate}`);
  if (d.lease_term_months != null)
    lines.push(`Term: ${d.lease_term_months} months`);
  if (d.commencement_date) lines.push(`Commencement: ${d.commencement_date}`);
  if (d.estimated_commission != null)
    lines.push(`Est. commission: ${formatMoney(d.estimated_commission)}`);
  if (d.estimated_close_date) lines.push(`Est. close: ${d.estimated_close_date}`);
  if (d.next_action)
    lines.push(
      `Next action: ${d.next_action}${
        d.next_action_due ? ` (due ${d.next_action_due})` : ""
      }`,
    );
  if (d.last_activity_at) lines.push(`Last activity: ${d.last_activity_at}`);
  lines.push(`View: https://dealdesk.com/deals/${d.id}`);
  return lines.join("\n");
}

function formatMoney(n: number): string {
  if (!Number.isFinite(n) || n === 0) return "$0";
  if (Math.abs(n) >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 1_000) return `$${(n / 1_000).toFixed(0)}K`;
  return `$${n.toFixed(0)}`;
}

function formatSf(n: number): string {
  if (!Number.isFinite(n) || n === 0) return "0 sf";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M sf`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K sf`;
  return `${n.toFixed(0)} sf`;
}

// ---------------------------------------------------------------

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
