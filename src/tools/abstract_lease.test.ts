import { describe, it, expect, vi } from "vitest";
import { abstractLeaseTool } from "./abstract_lease.js";
import {
  DealDeskAuthError,
  DealDeskError,
  type DealDeskClient,
} from "../client.js";
import type { ToolContext } from "./types.js";

/**
 * Build a fake DealDeskClient whose get/post are vitest spies the test
 * controls. We don't spin up a real HTTP server — these tests verify
 * the handler's orchestration (submit → poll → format), not the wire.
 */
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

describe("abstract_lease handler", () => {
  it("submits, polls until completed, and returns a formatted summary", async () => {
    // Pretend poll #1 returns 'processing', poll #2 returns 'completed'.
    // Use fake timers to run the sleeps instantly.
    vi.useFakeTimers();
    const client = makeClient({
      post: vi.fn().mockResolvedValue({
        abstract_id: "abs_abc",
        status: "pending",
        status_url: "https://api.example.com/api/v1/abstracts/abs_abc",
      }),
      get: vi
        .fn()
        .mockResolvedValueOnce({
          data: {
            id: "abs_abc",
            status: "processing",
            file_name: "lease.pdf",
            page_count: null,
            processing_started_at: null,
            processing_completed_at: null,
            error_message: null,
            extracted_data: null,
            created_at: "2026-04-23T00:00:00Z",
          },
        })
        .mockResolvedValueOnce({
          data: {
            id: "abs_abc",
            status: "completed",
            file_name: "lease.pdf",
            page_count: 37,
            processing_started_at: "2026-04-23T00:00:05Z",
            processing_completed_at: "2026-04-23T00:01:20Z",
            error_message: null,
            extracted_data: {
              tenant_name: "Acme Widgets, Inc.",
              landlord_name: "123 Main Street LLC",
              property_address: "123 Main Street, Suite 400, Austin, TX",
              premises_sf: 8500,
              commencement_date: "2026-06-01",
              expiration_date: "2031-05-31",
              lease_term_months: 60,
              base_rent_initial: "$255,000/yr",
              base_rent_psf: "$30.00/yr",
              expense_structure: "NNN",
              ti_allowance: "$40/RSF",
              security_deposit: "$42,500",
            },
            created_at: "2026-04-23T00:00:00Z",
          },
        }),
    });

    const handlerPromise = abstractLeaseTool.handler(
      { pdf_url: "https://example.com/lease.pdf" },
      makeCtx(client),
    );
    // Advance time so the poll sleeps resolve.
    await vi.advanceTimersByTimeAsync(10_000);
    const result = await handlerPromise;

    expect(result.isError).toBeFalsy();
    const text = result.content[0]?.text ?? "";
    expect(text).toContain("Lease abstracted: lease.pdf");
    expect(text).toContain("Abstract ID: abs_abc");
    expect(text).toContain("Tenant: Acme Widgets, Inc.");
    expect(text).toContain("Size: 8500");
    expect(text).toContain("Expense structure: NNN");
    expect(text).toContain("Full extraction (JSON):");
    vi.useRealTimers();
  });

  it("returns isError=true with a helpful message when the key is missing", async () => {
    const client = makeClient({
      post: vi.fn().mockRejectedValue(
        new DealDeskAuthError(
          "DEALDESK_API_KEY is not set.",
          401,
          "unauthorized",
        ),
      ),
    });
    const result = await abstractLeaseTool.handler(
      { pdf_url: "https://example.com/lease.pdf" },
      makeCtx(client),
    );
    expect(result.isError).toBe(true);
    const body = JSON.parse(result.content[0]?.text ?? "{}");
    expect(body.code).toBe("unauthorized");
    expect(body.help).toContain("DEALDESK_API_KEY");
  });

  it("surfaces server-side bad_request as an isError result", async () => {
    const client = makeClient({
      post: vi.fn().mockRejectedValue(
        new DealDeskError(
          400,
          "invalid_url",
          "pdf_url must use https://.",
        ),
      ),
    });
    const result = await abstractLeaseTool.handler(
      { pdf_url: "file:///etc/passwd" },
      makeCtx(client),
    );
    expect(result.isError).toBe(true);
    const body = JSON.parse(result.content[0]?.text ?? "{}");
    expect(body.code).toBe("invalid_url");
    expect(body.http_status).toBe(400);
  });

  it("returns a pending payload if the job doesn't finish within the poll window", async () => {
    vi.useFakeTimers();
    const client = makeClient({
      post: vi.fn().mockResolvedValue({
        abstract_id: "abs_slow",
        status: "pending",
        status_url: "https://api.example.com/api/v1/abstracts/abs_slow",
      }),
      // Every poll returns 'processing' — we never reach 'completed'.
      get: vi.fn().mockResolvedValue({
        data: {
          id: "abs_slow",
          status: "processing",
          file_name: "big.pdf",
          page_count: null,
          processing_started_at: null,
          processing_completed_at: null,
          error_message: null,
          extracted_data: null,
          created_at: "2026-04-23T00:00:00Z",
        },
      }),
    });
    const handlerPromise = abstractLeaseTool.handler(
      { pdf_url: "https://example.com/big.pdf" },
      makeCtx(client),
    );
    // Burn past POLL_TIMEOUT_MS.
    await vi.advanceTimersByTimeAsync(120_000);
    const result = await handlerPromise;
    expect(result.isError).toBeFalsy();
    const body = JSON.parse(result.content[0]?.text ?? "{}");
    expect(body.status).toBe("pending");
    expect(body.abstract_id).toBe("abs_slow");
    expect(body.status_url).toContain("/api/v1/abstracts/abs_slow");
    vi.useRealTimers();
  });
});
