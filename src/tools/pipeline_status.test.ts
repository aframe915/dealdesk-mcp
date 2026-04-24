import { describe, it, expect, vi } from "vitest";
import { pipelineStatusTool } from "./pipeline_status.js";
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

// Build a minimal deal row for testing aggregation.
function row(partial: Partial<Record<string, unknown>>) {
  return {
    id: partial.id ?? "deal_x",
    name: null,
    status: "active",
    stage: partial.stage ?? "prospecting",
    deal_side: null,
    property_name: null,
    property_address: null,
    tenant_name: null,
    landlord_name: null,
    space_size_sf: partial.space_size_sf ?? 0,
    lease_type: null,
    asking_rate: null,
    proposed_rate: null,
    lease_term_months: null,
    commencement_date: null,
    estimated_close_date: null,
    estimated_commission: partial.estimated_commission ?? 0,
    next_action: null,
    next_action_due: null,
    stage_changed_at: null,
    last_activity_at: null,
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
    ...partial,
  };
}

describe("pipeline_status handler - summary mode", () => {
  it("paginates through the list endpoint and aggregates by stage", async () => {
    const page1 = {
      data: [
        row({ id: "d1", stage: "prospecting", space_size_sf: 5000, estimated_commission: 50_000 }),
        row({ id: "d2", stage: "prospecting", space_size_sf: 8000, estimated_commission: 80_000 }),
        row({ id: "d3", stage: "loi_out", space_size_sf: 12_000, estimated_commission: 180_000 }),
      ],
      next_cursor: "cursor-1",
      has_more: true,
    };
    const page2 = {
      data: [
        row({ id: "d4", stage: "touring", space_size_sf: 6500, estimated_commission: 65_000 }),
        row({ id: "d5", stage: "executed", space_size_sf: 10_000, estimated_commission: 150_000 }),
      ],
      next_cursor: null,
      has_more: false,
    };
    const get = vi.fn().mockResolvedValueOnce(page1).mockResolvedValueOnce(page2);
    const client = makeClient({ get });

    const result = await pipelineStatusTool.handler({}, makeCtx(client));

    expect(result.isError).toBeFalsy();
    expect(get).toHaveBeenCalledTimes(2);
    // First call: no cursor.
    expect(get.mock.calls[0]?.[1]).toEqual({ limit: 100 });
    // Second call: carries the cursor.
    expect(get.mock.calls[1]?.[1]).toEqual({ limit: 100, cursor: "cursor-1" });

    const text = result.content[0]?.text ?? "";
    expect(text).toContain("Pipeline: 5 deals");
    expect(text).toContain("prospecting");
    expect(text).toContain("loi_out");
    expect(text).toContain("touring");
    expect(text).toContain("executed");
    // Stages are listed in funnel order, not insert order.
    expect(text.indexOf("prospecting")).toBeLessThan(text.indexOf("touring"));
    expect(text.indexOf("touring")).toBeLessThan(text.indexOf("loi_out"));
    expect(text.indexOf("loi_out")).toBeLessThan(text.indexOf("executed"));
    // Totals line.
    expect(text).toMatch(/Totals: .+ sf, .+ estimated commission/);
  });

  it("returns a friendly message when the pipeline is empty", async () => {
    const client = makeClient({
      get: vi.fn().mockResolvedValue({
        data: [],
        next_cursor: null,
        has_more: false,
      }),
    });
    const result = await pipelineStatusTool.handler({}, makeCtx(client));
    expect(result.isError).toBeFalsy();
    expect(result.content[0]?.text).toContain("Pipeline is empty");
  });

  it("filters by stage when requested", async () => {
    const client = makeClient({
      get: vi.fn().mockResolvedValue({
        data: [
          row({ id: "d1", stage: "prospecting" }),
          row({ id: "d2", stage: "loi_out" }),
          row({ id: "d3", stage: "loi_out" }),
        ],
        next_cursor: null,
        has_more: false,
      }),
    });
    const result = await pipelineStatusTool.handler(
      { stage: "loi_out" },
      makeCtx(client),
    );
    expect(result.isError).toBeFalsy();
    const text = result.content[0]?.text ?? "";
    expect(text).toContain("Pipeline: 2 deals (stage: loi_out)");
    expect(text).not.toContain("prospecting");
  });

  it("returns a no-deals message when the stage filter matches nothing", async () => {
    const client = makeClient({
      get: vi.fn().mockResolvedValue({
        data: [row({ id: "d1", stage: "prospecting" })],
        next_cursor: null,
        has_more: false,
      }),
    });
    const result = await pipelineStatusTool.handler(
      { stage: "executed" },
      makeCtx(client),
    );
    expect(result.content[0]?.text).toContain(
      'No deals currently in stage "executed"',
    );
  });
});

describe("pipeline_status handler - detail mode", () => {
  it("GETs a single deal and formats the detail view", async () => {
    const get = vi.fn().mockResolvedValue({
      data: row({
        id: "deal_abc",
        name: "Acme / 123 Main",
        stage: "loi_out",
        deal_side: "tenant_rep",
        tenant_name: "Acme Widgets, Inc.",
        landlord_name: "123 Main Street LLC",
        property_address: "123 Main Street, Suite 400, Austin, TX",
        space_size_sf: 8500,
        lease_type: "nnn",
        proposed_rate: 30,
        lease_term_months: 60,
        commencement_date: "2026-07-01",
        estimated_commission: 125_000,
        estimated_close_date: "2026-06-15",
        next_action: "Send counter-LOI",
        next_action_due: "2026-04-26",
        last_activity_at: "2026-04-15T12:00:00Z",
      }),
    });
    const client = makeClient({ get });
    const result = await pipelineStatusTool.handler(
      { deal_id: "deal_abc" },
      makeCtx(client),
    );
    expect(result.isError).toBeFalsy();
    expect(get).toHaveBeenCalledWith("/api/v1/deals/deal_abc");
    const text = result.content[0]?.text ?? "";
    expect(text).toContain("Deal: Acme / 123 Main");
    expect(text).toContain("Stage: loi_out");
    expect(text).toContain("Tenant: Acme Widgets, Inc.");
    expect(text).toContain("Size: 8,500 sf");
    expect(text).toContain("Term: 60 months");
    expect(text).toContain("Next action: Send counter-LOI (due 2026-04-26)");
    expect(text).toContain("View: https://dealdesk.com/deals/deal_abc");
  });

  it("surfaces 404 deal-not-found as isError", async () => {
    const client = makeClient({
      get: vi.fn().mockRejectedValue(
        new DealDeskError(404, "not_found", "Deal not found."),
      ),
    });
    const result = await pipelineStatusTool.handler(
      { deal_id: "deal_missing" },
      makeCtx(client),
    );
    expect(result.isError).toBe(true);
    const body = JSON.parse(result.content[0]?.text ?? "{}");
    expect(body.code).toBe("not_found");
    expect(body.http_status).toBe(404);
  });
});

describe("pipeline_status handler - errors", () => {
  it("returns isError with help when the key is missing", async () => {
    const client = makeClient({
      get: vi.fn().mockRejectedValue(
        new DealDeskAuthError(
          "DEALDESK_API_KEY is not set.",
          401,
          "unauthorized",
        ),
      ),
    });
    const result = await pipelineStatusTool.handler({}, makeCtx(client));
    expect(result.isError).toBe(true);
    const body = JSON.parse(result.content[0]?.text ?? "{}");
    expect(body.code).toBe("unauthorized");
    expect(body.help).toContain("DEALDESK_API_KEY");
  });
});
