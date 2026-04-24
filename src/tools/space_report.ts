import type { ToolDefinition, ToolResult } from "./types.js";
import {
  DealDeskAuthError,
  DealDeskError,
  DealDeskRateLimitError,
  DealDeskTimeoutError,
} from "../client.js";

/**
 * space_report - generate a branded DealDesk space report.
 *
 * Produces a property marketing piece (hero image, specs, market
 * context, broker contact block) that a broker can send to a tenant
 * or investor. Backing endpoint:
 *   POST /api/v1/space-reports
 * which synchronously renders the report HTML and stores a row in
 * `space_reports`. The PDF is produced on demand at
 *   GET /api/v1/space-reports/{id}/pdf
 * and we surface that URL in the response so the broker can grab it
 * without leaving the chat.
 *
 * Either `property_id` or `address` must be supplied. With `address`
 * only, the backend tries to match an existing property or creates a
 * draft record to hang the report off of.
 */

interface SpaceReportArgs {
  property_id?: string;
  address?: string;
  template?: "one_pager" | "full_om" | "tour_book";
  branding?: {
    firm_name?: string;
    logo_url?: string;
    accent_color?: string;
    broker_name?: string;
    broker_email?: string;
    broker_phone?: string;
  };
  include_financials?: boolean;
  include_comps?: boolean;
  notes?: string;
  include_html?: boolean;
}

interface SpaceReportResponse {
  data: {
    id: string;
    property_id: string | null;
    property_address: string | null;
    template: string;
    status: string;
    version: number;
    include_financials: boolean;
    include_comps: boolean;
    generated_html: string | null;
    pdf_url: string | null;
    created_at: string;
  };
}

export const spaceReportTool: ToolDefinition = {
  name: "space_report",
  description:
    "Generate a branded DealDesk space report - a property marketing piece " +
    "with hero photo, specs, market context, and broker contact block. Use " +
    "whenever the user asks to 'build a space report', 'put together a " +
    "marketing package', 'generate a property one-pager', or 'make an OM'. " +
    "Returns a view URL plus a direct PDF link.",
  inputSchema: {
    type: "object",
    properties: {
      property_id: {
        type: "string",
        description:
          "DealDesk property ID. Preferred input when known. Get it from " +
          "the dashboard URL.",
      },
      address: {
        type: "string",
        description:
          "Fallback: street address if the property is not yet in " +
          "DealDesk. The server will match or create a draft property.",
      },
      template: {
        type: "string",
        enum: ["one_pager", "full_om", "tour_book"],
        default: "one_pager",
        description:
          "Output template. one_pager = single-page flyer; full_om = " +
          "multi-page offering memorandum; tour_book = walkthrough deck.",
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
          "false since most marketing is pre-pricing.",
      },
      include_comps: {
        type: "boolean",
        default: true,
        description:
          "If true, embed a small comps table sourced from the DealDesk " +
          "listing-comps index.",
      },
      notes: {
        type: "string",
        description:
          "Free-form broker notes inserted verbatim into the 'Highlights' " +
          "section.",
      },
      include_html: {
        type: "boolean",
        default: false,
        description:
          "If true, include the full generated HTML in the response. " +
          "Default is false; the view URL and PDF link are usually enough.",
      },
    },
    additionalProperties: false,
  },
  async handler(rawArgs, ctx): Promise<ToolResult> {
    const args = rawArgs as unknown as SpaceReportArgs;

    if (!args.property_id && !args.address) {
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                tool: "space_report",
                status: "error",
                code: "invalid_arguments",
                message:
                  "Either property_id or address is required. Pass " +
                  "property_id if the property is already in DealDesk, or " +
                  "address to match/create a draft.",
              },
              null,
              2,
            ),
          },
        ],
        isError: true,
      };
    }

    const { include_html, ...body } = args;
    void include_html;

    let resp: SpaceReportResponse;
    try {
      resp = await ctx.client.post<SpaceReportResponse>(
        "/api/v1/space-reports",
        body,
      );
    } catch (err) {
      return errorResult("space_report", err);
    }

    const r = resp.data;
    const lines: string[] = [];
    lines.push(
      `Space report drafted${r.property_address ? ` for ${r.property_address}` : ""}.`,
    );
    lines.push(`Report ID: ${r.id}`);
    lines.push(`Template: ${r.template}`);
    lines.push(`Status: ${r.status}`);
    lines.push(`Version: ${r.version}`);
    lines.push(`View: https://dealdesk.com/space-reports/${r.id}`);
    lines.push(
      `PDF: ${r.pdf_url ?? `https://dealdesk.com/space-reports/${r.id}/pdf`}`,
    );

    const toggles: string[] = [];
    toggles.push(`financials ${r.include_financials ? "on" : "off"}`);
    toggles.push(`comps ${r.include_comps ? "on" : "off"}`);
    lines.push(`Options: ${toggles.join(" \u00b7 ")}`);

    let text = lines.join("\n");
    if (args.include_html && r.generated_html) {
      text += "\n\nGenerated HTML:\n" + r.generated_html;
    } else {
      text +=
        "\n\nTip: pass include_html=true to get the full rendered HTML " +
        "back in the response. Or hit the PDF URL above to download the " +
        "printable version.";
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
