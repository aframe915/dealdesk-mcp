import type { ToolDefinition, ToolResult } from "./types.js";
import {
  DealDeskAuthError,
  DealDeskError,
  DealDeskRateLimitError,
  DealDeskTimeoutError,
} from "../client.js";

/**
 * abstract_lease - flagship tool.
 *
 * Takes a lease PDF URL, returns structured key terms, rent schedule,
 * options, NNN structure, with page-level citations.
 *
 * Under the hood:
 *   POST /api/v1/abstracts/from-url   - enqueues the job
 *   GET  /api/v1/abstracts/{id}       - poll until status=completed
 *
 * The MCP contract is blocking: we wait up to POLL_TIMEOUT_MS for the
 * worker to finish. On timeout we return the abstract_id + poll_url so
 * the caller can retry (or render in the DealDesk web UI).
 */

const POLL_TIMEOUT_MS = 110_000;
const POLL_INTERVAL_MS = 2_500;

interface FromUrlResponse {
  abstract_id: string;
  status: "pending";
  status_url: string;
}

interface AbstractStatusResponse {
  data: {
    id: string;
    status: "pending" | "processing" | "completed" | "failed";
    file_name: string;
    page_count: number | null;
    processing_started_at: string | null;
    processing_completed_at: string | null;
    error_message: string | null;
    extracted_data: Record<string, unknown> | null;
    created_at: string;
  };
}

interface AbstractLeaseArgs {
  pdf_url: string;
  options?: {
    include_citations?: boolean;
    fields?: string[];
    confidence_threshold?: number;
  };
  deal_id?: string;
}

export const abstractLeaseTool: ToolDefinition = {
  name: "abstract_lease",
  description:
    "Abstract a commercial real estate lease PDF in ~90 seconds. Returns " +
    "key terms (tenant, landlord, premises, term, rent schedule, options, " +
    "NNN structure, TI, free rent) with page-level citations back to the " +
    "source document. Use this whenever the user provides a lease PDF URL " +
    "or asks to pull the key terms from this lease.",
  inputSchema: {
    type: "object",
    properties: {
      pdf_url: {
        type: "string",
        format: "uri",
        description:
          "Publicly accessible URL of the lease PDF. The DealDesk server " +
          "will fetch and parse it.",
      },
      deal_id: {
        type: "string",
        format: "uuid",
        description:
          "Optional. If present, the resulting abstract is linked to this " +
          "deal in DealDesk.",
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
  async handler(rawArgs, ctx): Promise<ToolResult> {
    const args = rawArgs as unknown as AbstractLeaseArgs;

    // 1. Submit.
    let submission: FromUrlResponse;
    try {
      submission = await ctx.client.post<FromUrlResponse>(
        "/api/v1/abstracts/from-url",
        {
          pdf_url: args.pdf_url,
          ...(args.deal_id ? { deal_id: args.deal_id } : {}),
          ...(args.options ? { options: args.options } : {}),
        },
      );
    } catch (err) {
      return errorResult("abstract_lease", err);
    }

    // 2. Poll.
    const deadline = Date.now() + POLL_TIMEOUT_MS;
    let latest: AbstractStatusResponse["data"] | null = null;
    while (Date.now() < deadline) {
      await sleep(POLL_INTERVAL_MS);
      try {
        const r = await ctx.client.get<AbstractStatusResponse>(
          `/api/v1/abstracts/${submission.abstract_id}`,
        );
        latest = r.data;
        if (latest.status === "completed" || latest.status === "failed") break;
      } catch (err) {
        if (ctx.debug) {
          process.stderr.write(
            `[abstract_lease] poll error (continuing): ${
              err instanceof Error ? err.message : String(err)
            }\n`,
          );
        }
      }
    }

    // 3. Format response.
    if (!latest) {
      return pendingResult(submission);
    }
    if (latest.status === "failed") {
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                status: "failed",
                abstract_id: submission.abstract_id,
                error:
                  latest.error_message ?? "Abstraction failed (no details).",
                view_url: `https://dealdesk.com/abstracts/${submission.abstract_id}`,
              },
              null,
              2,
            ),
          },
        ],
        isError: true,
      };
    }
    if (latest.status !== "completed") {
      return pendingResult(submission);
    }

    return {
      content: [
        {
          type: "text",
          text: formatCompleted(
            submission.abstract_id,
            latest.file_name,
            latest.page_count,
            latest.extracted_data ?? {},
          ),
        },
      ],
    };
  },
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function pendingResult(submission: FromUrlResponse): ToolResult {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            status: "pending",
            abstract_id: submission.abstract_id,
            message:
              "Abstract is still running after the poll timeout. Check " +
              "status_url or view it in the DealDesk web app.",
            status_url: submission.status_url,
            view_url: `https://dealdesk.com/abstracts/${submission.abstract_id}`,
          },
          null,
          2,
        ),
      },
    ],
  };
}

function formatCompleted(
  abstractId: string,
  fileName: string,
  pageCount: number | null,
  extracted: Record<string, unknown>,
): string {
  const summaryLines: string[] = [];
  summaryLines.push(`Lease abstracted: ${fileName}`);
  if (pageCount != null) summaryLines.push(`Pages: ${pageCount}`);
  summaryLines.push(`Abstract ID: ${abstractId}`);
  summaryLines.push(`View: https://dealdesk.com/abstracts/${abstractId}`);

  const picks: Array<[string, string]> = [
    ["Tenant", "tenant_name"],
    ["Landlord", "landlord_name"],
    ["Premises", "property_address"],
    ["Size", "premises_sf"],
    ["Commencement", "commencement_date"],
    ["Expiration", "expiration_date"],
    ["Term (months)", "lease_term_months"],
    ["Base rent", "base_rent_initial"],
    ["Rent PSF", "base_rent_psf"],
    ["Expense structure", "expense_structure"],
    ["TI allowance", "ti_allowance"],
    ["Security deposit", "security_deposit"],
  ];
  const highlights: string[] = [];
  for (const [label, field] of picks) {
    const v = extracted[field];
    if (v !== undefined && v !== null && v !== "") {
      highlights.push(`- ${label}: ${String(v)}`);
    }
  }
  if (highlights.length > 0) {
    summaryLines.push("", "Key terms:", ...highlights);
  }

  return (
    summaryLines.join("\n") +
    "\n\nFull extraction (JSON):\n" +
    JSON.stringify({ id: abstractId, extracted_data: extracted }, null, 2)
  );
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
      {
        type: "text",
        text: JSON.stringify({ tool, ...body }, null, 2),
      },
    ],
    isError: true,
  };
}
