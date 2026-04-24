import { describe, it, expect, vi } from "vitest";
import { compsSearchTool } from "./comps_search.js";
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

describe("comps_search handler", () => {
  it("GETs /api/v1/comps with translated query params and formats results", async () => {
    const get = vi.fn().mockResolvedValue({
      data: [
        {
          id: "comp_1",
          deal_type: "lease",
          property_type: "office",
          property_address: "100 Main St, Austin, TX",
          market: "Austin, TX",
          submarket: "Downtown",
          tenant_name: "Acme Co",
          landlord_name: "BigCo REIT",
          premises_sf: 12_500,
          base_rent_psf: 48.5,
          lease_term_months: 84,
          expense_structure: "NNN",
          transaction_date: "2026-02-12",
        },
        {
          id: "comp_2",
          deal_type: "lease",
          property_type: "office",
          property_address: "200 Congress Ave, Austin, TX",
          submarket: "Downtown",
          premises_sf: 7_800,
          base_rent_psf: 52.0,
          lease_term_months: 60,
          expense_structure: "FS",
          transaction_date: "2026-03-01",
        },
      ],
      next_cursor: "cur_abc",
      has_more: true,
    });
    const client = makeClient({ get });

    const result = await compsSearchTool.handler(
      {
        metro: "Austin, TX",
        submarket: "Downtown",
        asset_class: "office",
        deal_type: "lease",
        size_range_sf: { min: 5000, max: 20000 },
        since: "2026-01-01",
      },
      makeCtx(client),
    );

    expect(result.isError).toBeFalsy();
    expect(get).toHaveBeenCalledTimes(1);
    const [path, query] = get.mock.calls[0] ?? [];
    expect(path).toBe("/api/v1/comps");
    expect(query).toMatchObject({
      market: "Austin, TX",
      submarket: "Downtown",
      property_type: "office",
      deal_type: "lease",
      sf_min: 5000,
      sf_max: 20000,
      date_from: "2026-01-01",
      limit: 25,
    });

    const text = result.content[0]?.text ?? "";
    expect(text).toContain("Austin, TX / Downtown");
    expect(text).toContain("firm book");
    expect(text).toContain("Returned: 2 comps");
    expect(text).toContain("100 Main St");
    expect(text).toContain("$48.50/SF");
    expect(text).toContain("cur_abc");
  });

  it("hits the marketplace path when marketplace=true", async () => {
    const get = vi.fn().mockResolvedValue({
      data: [],
      next_cursor: null,
      has_more: false,
    });
    const client = makeClient({ get });

    const result = await compsSearchTool.handler(
      { metro: "Chicago, IL", marketplace: true },
      makeCtx(client),
    );

    expect(result.isError).toBeFalsy();
    expect(get).toHaveBeenCalledWith(
      "/api/v1/comps/marketplace",
      expect.objectContaining({ market: "Chicago, IL", limit: 25 }),
    );
    const text = result.content[0]?.text ?? "";
    expect(text).toContain("marketplace (cross-firm)");
    expect(text).toContain("No comps match");
  });

  it("forwards a cursor on subsequent calls", async () => {
    const get = vi.fn().mockResolvedValue({
      data: [],
      next_cursor: null,
      has_more: false,
    });
    const client = makeClient({ get });

    await compsSearchTool.handler(
      { metro: "Austin, TX", cursor: "cur_xyz", limit: 50 },
      makeCtx(client),
    );

    const [, query] = get.mock.calls[0] ?? [];
    expect(query).toMatchObject({
      market: "Austin, TX",
      cursor: "cur_xyz",
      limit: 50,
    });
  });

  it("caps limit at 100 even if a larger value is passed", async () => {
    const get = vi.fn().mockResolvedValue({
      data: [],
      next_cursor: null,
      has_more: false,
    });
    const client = makeClient({ get });

    await compsSearchTool.handler(
      { metro: "Austin, TX", limit: 500 },
      makeCtx(client),
    );

    const [, query] = get.mock.calls[0] ?? [];
    expect((query as Record<string, unknown>).limit).toBe(100);
  });

  it("omits deal_type=any from the wire params", async () => {
    const get = vi.fn().mockResolvedValue({
      data: [],
      next_cursor: null,
      has_more: false,
    });
    const client = makeClient({ get });

    await compsSearchTool.handler(
      { metro: "Austin, TX", deal_type: "any" },
      makeCtx(client),
    );

    const [, query] = get.mock.calls[0] ?? [];
    expect((query as Record<string, unknown>).deal_type).toBeUndefined();
  });

  it("returns isError when the API key is missing", async () => {
    const client = makeClient({
      get: vi.fn().mockRejectedValue(
        new DealDeskAuthError(
          "DEALDESK_API_KEY is not set.",
          401,
          "unauthorized",
        ),
      ),
    });
    const result = await compsSearchTool.handler(
      { metro: "Austin, TX" },
      makeCtx(client),
    );
    expect(result.isError).toBe(true);
    const body = JSON.parse(result.content[0]?.text ?? "{}");
    expect(body.code).toBe("unauthorized");
    expect(body.help).toContain("DEALDESK_API_KEY");
  });

  it("surfaces a 400 from the server with http_status", async () => {
    const client = makeClient({
      get: vi.fn().mockRejectedValue(
        new DealDeskError(400, "invalid_market", "Unknown metro."),
      ),
    });
    const result = await compsSearchTool.handler(
      { metro: "Nowhere, ZZ" },
      makeCtx(client),
    );
    expect(result.isError).toBe(true);
    const body = JSON.parse(result.content[0]?.text ?? "{}");
    expect(body.code).toBe("invalid_market");
    expect(body.http_status).toBe(400);
  });
});
