import { describe, it, expect, vi } from "vitest";
import { draftLoiTool } from "./draft_loi.js";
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

describe("draft_loi handler", () => {
  it("POSTs to /api/v1/lois and formats the response", async () => {
    const post = vi.fn().mockResolvedValue({
      data: {
        id: "loi_123",
        deal_id: "deal_abc",
        version: 1,
        status: "draft",
        loi_date: "2026-04-24",
        expiration_date: "2026-05-08",
        proposed_commencement: "2026-07-01",
        proposed_term_months: 60,
        proposed_rate: 30,
        rate_type: "per_sf_annual",
        proposed_ti: 40,
        proposed_free_rent: 3,
        proposed_escalation: 3,
        generated_html: "<html><body>LOI body</body></html>",
        created_at: "2026-04-24T00:00:00Z",
      },
    });
    const client = makeClient({ post });

    const result = await draftLoiTool.handler(
      {
        deal_id: "deal_abc",
        proposed_commencement: "2026-07-01",
        proposed_term_months: 60,
        proposed_rate: 30,
        rate_type: "per_sf_annual",
        proposed_ti: 40,
        proposed_free_rent: 3,
        proposed_escalation: 3,
      },
      makeCtx(client),
    );

    expect(result.isError).toBeFalsy();
    expect(post).toHaveBeenCalledWith(
      "/api/v1/lois",
      expect.objectContaining({
        deal_id: "deal_abc",
        proposed_term_months: 60,
        proposed_rate: 30,
      }),
    );
    // include_html should be stripped from the outgoing body.
    const sentBody = post.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(sentBody.include_html).toBeUndefined();

    const text = result.content[0]?.text ?? "";
    expect(text).toContain("LOI drafted for deal deal_abc.");
    expect(text).toContain("LOI ID: loi_123");
    expect(text).toContain("Version: 1");
    expect(text).toContain("Term (months): 60");
    expect(text).toContain("TI allowance ($/RSF): 40");
    // HTML is suppressed unless include_html=true.
    expect(text).not.toContain("LOI body");
    expect(text).toContain("include_html=true");
  });

  it("includes the full HTML when include_html=true", async () => {
    const client = makeClient({
      post: vi.fn().mockResolvedValue({
        data: {
          id: "loi_html",
          deal_id: "deal_html",
          version: 1,
          status: "draft",
          loi_date: null,
          expiration_date: null,
          proposed_commencement: null,
          proposed_term_months: null,
          proposed_rate: null,
          rate_type: null,
          proposed_ti: null,
          proposed_free_rent: null,
          proposed_escalation: null,
          generated_html: "<html>hello</html>",
          created_at: "2026-04-24T00:00:00Z",
        },
      }),
    });
    const result = await draftLoiTool.handler(
      { deal_id: "deal_html", include_html: true },
      makeCtx(client),
    );
    expect(result.content[0]?.text).toContain("<html>hello</html>");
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
    const result = await draftLoiTool.handler(
      { deal_id: "deal_x" },
      makeCtx(client),
    );
    expect(result.isError).toBe(true);
    const body = JSON.parse(result.content[0]?.text ?? "{}");
    expect(body.code).toBe("unauthorized");
    expect(body.help).toContain("DEALDESK_API_KEY");
  });

  it("surfaces a 404 deal-not-found as isError", async () => {
    const client = makeClient({
      post: vi.fn().mockRejectedValue(
        new DealDeskError(404, "not_found", "Deal not found."),
      ),
    });
    const result = await draftLoiTool.handler(
      { deal_id: "deal_missing" },
      makeCtx(client),
    );
    expect(result.isError).toBe(true);
    const body = JSON.parse(result.content[0]?.text ?? "{}");
    expect(body.code).toBe("not_found");
    expect(body.http_status).toBe(404);
  });

  it("surfaces a validation error as isError", async () => {
    const client = makeClient({
      post: vi.fn().mockRejectedValue(
        new DealDeskError(
          400,
          "invalid_rate_type",
          "rate_type must be per_sf_annual, per_sf_monthly, or total_monthly.",
        ),
      ),
    });
    const result = await draftLoiTool.handler(
      {
        deal_id: "deal_bad",
        rate_type: "nonsense" as unknown as
          | "per_sf_annual"
          | "per_sf_monthly"
          | "total_monthly",
      },
      makeCtx(client),
    );
    expect(result.isError).toBe(true);
    const body = JSON.parse(result.content[0]?.text ?? "{}");
    expect(body.code).toBe("invalid_rate_type");
    expect(body.http_status).toBe(400);
  });
});
