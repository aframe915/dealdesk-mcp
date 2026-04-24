import { describe, it, expect, vi } from "vitest";
import { spaceReportTool } from "./space_report.js";
import {
  DealDeskAuthError,
  DealDeskError,
  type DealDeskClient,
} from "../client.js";
import type { ToolContext } from "./types.js";

function makeClient(
  overrides: Partial<DealDeskClient> = {},
): DealDeskClient {
  return {
    apiUrl: "https://api.example.com",
    hasApiKey: true,
    get: vi.fn(),
    post: vi.fn(),
    ...overrides,
  } as DealDeskClient;
}

function makeCtx(client: DealDeskClient): ToolContext {
  return { client, debug: false };
}

describe("space_report handler", () => {
  it("POSTs to /api/v1/space-reports and formats the summary", async () => {
    const post = vi.fn().mockResolvedValue({
      data: {
        id: "sr_abc",
        property_id: "prop_123",
        property_address: "500 Brickell Ave, Miami, FL",
        template: "one_pager",
        status: "draft",
        version: 1,
        include_financials: false,
        include_comps: true,
        generated_html: "<html><body>one pager</body></html>",
        pdf_url: "https://dealdesk.com/space-reports/sr_abc/pdf",
        created_at: "2026-04-24T00:00:00Z",
      },
    });
    const client = makeClient({ post });

    const result = await spaceReportTool.handler(
      {
        property_id: "prop_123",
        template: "one_pager",
        include_comps: true,
        notes: "Corner unit, Biscayne views.",
      },
      makeCtx(client),
    );

    expect(result.isError).toBeFalsy();
    expect(post).toHaveBeenCalledWith(
      "/api/v1/space-reports",
      expect.objectContaining({
        property_id: "prop_123",
        template: "one_pager",
        include_comps: true,
        notes: "Corner unit, Biscayne views.",
      }),
    );
    // include_html must be stripped from the outgoing body.
    const sentBody = post.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(sentBody.include_html).toBeUndefined();

    const text = result.content[0]?.text ?? "";
    expect(text).toContain("500 Brickell Ave, Miami, FL");
    expect(text).toContain("Report ID: sr_abc");
    expect(text).toContain("Template: one_pager");
    expect(text).toContain(
      "PDF: https://dealdesk.com/space-reports/sr_abc/pdf",
    );
    expect(text).toContain("financials off");
    expect(text).toContain("comps on");
    // HTML suppressed by default.
    expect(text).not.toContain("one pager</body>");
    expect(text).toContain("include_html=true");
  });

  it("includes the full HTML when include_html=true", async () => {
    const client = makeClient({
      post: vi.fn().mockResolvedValue({
        data: {
          id: "sr_html",
          property_id: null,
          property_address: "111 Pine St",
          template: "full_om",
          status: "draft",
          version: 1,
          include_financials: true,
          include_comps: false,
          generated_html: "<html>FULL OM</html>",
          pdf_url: null,
          created_at: "2026-04-24T00:00:00Z",
        },
      }),
    });
    const result = await spaceReportTool.handler(
      {
        address: "111 Pine St",
        template: "full_om",
        include_financials: true,
        include_comps: false,
        include_html: true,
      },
      makeCtx(client),
    );
    const text = result.content[0]?.text ?? "";
    expect(text).toContain("<html>FULL OM</html>");
    // Falls back to the standard PDF URL when the server didn't supply one.
    expect(text).toContain(
      "PDF: https://dealdesk.com/space-reports/sr_html/pdf",
    );
    expect(text).toContain("financials on");
    expect(text).toContain("comps off");
  });

  it("returns isError without calling the API when neither property_id nor address is set", async () => {
    const post = vi.fn();
    const client = makeClient({ post });

    const result = await spaceReportTool.handler({}, makeCtx(client));

    expect(result.isError).toBe(true);
    expect(post).not.toHaveBeenCalled();
    const body = JSON.parse(result.content[0]?.text ?? "{}");
    expect(body.code).toBe("invalid_arguments");
    expect(body.message).toContain("property_id or address");
  });

  it("returns isError with helpful message when the key is missing", async () => {
    const client = makeClient({
      post: vi.fn().mockRejectedValue(
        new DealDeskAuthError(
          "DEALDESK_API_KEY is not set.",
          401,
          "unauthorized",
        ),
      ),
    });
    const result = await spaceReportTool.handler(
      { property_id: "prop_x" },
      makeCtx(client),
    );
    expect(result.isError).toBe(true);
    const body = JSON.parse(result.content[0]?.text ?? "{}");
    expect(body.code).toBe("unauthorized");
    expect(body.help).toContain("DEALDESK_API_KEY");
  });

  it("surfaces a 404 property-not-found as isError", async () => {
    const client = makeClient({
      post: vi.fn().mockRejectedValue(
        new DealDeskError(404, "not_found", "Property not found."),
      ),
    });
    const result = await spaceReportTool.handler(
      { property_id: "prop_missing" },
      makeCtx(client),
    );
    expect(result.isError).toBe(true);
    const body = JSON.parse(result.content[0]?.text ?? "{}");
    expect(body.code).toBe("not_found");
    expect(body.http_status).toBe(404);
  });
});
