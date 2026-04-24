import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createDealDeskClient,
  DealDeskAuthError,
  DealDeskError,
  DealDeskRateLimitError,
  DealDeskTimeoutError,
} from "./client.js";

// Mock global fetch. We restore it in afterEach so tests don't leak into
// each other.
const originalFetch = globalThis.fetch;

function mockFetch(impl: typeof fetch): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (globalThis as any).fetch = impl;
}

function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

beforeEach(() => {
  // Fresh mock per test.
  mockFetch(originalFetch);
});

afterEach(() => {
  mockFetch(originalFetch);
});

describe("createDealDeskClient", () => {
  it("throws DealDeskAuthError on GET when no key is configured", async () => {
    const client = createDealDeskClient({
      apiKey: undefined,
      apiUrl: "https://api.example.com",
      timeoutMs: 5000,
      debug: false,
    });
    await expect(client.get("/whatever")).rejects.toBeInstanceOf(
      DealDeskAuthError,
    );
    await expect(client.get("/whatever")).rejects.toMatchObject({
      code: "unauthorized",
    });
  });

  it("sends Bearer header and returns JSON on 200", async () => {
    const captured: { url?: string; init?: RequestInit } = {};
    mockFetch(async (input, init) => {
      captured.url = typeof input === "string" ? input : (input as URL).toString();
      captured.init = init;
      return jsonResponse(200, { data: { id: "abs_123" } });
    });

    const client = createDealDeskClient({
      apiKey: "dd_live_abcdefghijklmnopqrstuvwx",
      apiUrl: "https://api.example.com",
      timeoutMs: 5000,
      debug: false,
    });
    const result = await client.get<{ data: { id: string } }>(
      "/api/v1/abstracts/abs_123",
    );
    expect(result.data.id).toBe("abs_123");
    expect(captured.url).toBe("https://api.example.com/api/v1/abstracts/abs_123");
    const headers = captured.init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe(
      "Bearer dd_live_abcdefghijklmnopqrstuvwx",
    );
    expect(headers.Accept).toBe("application/json");
  });

  it("POSTs a JSON body with Content-Type", async () => {
    const captured: { body?: string; headers?: Record<string, string> } = {};
    mockFetch(async (_input, init) => {
      captured.body = init?.body as string;
      captured.headers = init?.headers as Record<string, string>;
      return jsonResponse(202, {
        abstract_id: "abs_x",
        status: "pending",
        status_url: "https://api.example.com/api/v1/abstracts/abs_x",
      });
    });

    const client = createDealDeskClient({
      apiKey: "dd_live_xxxxxxxxxxxxxxxxxxxxxxxx",
      apiUrl: "https://api.example.com/",
      timeoutMs: 5000,
      debug: false,
    });
    const r = await client.post<{ abstract_id: string; status: string }>(
      "/api/v1/abstracts/from-url",
      { pdf_url: "https://example.com/lease.pdf" },
    );
    expect(r.abstract_id).toBe("abs_x");
    expect(captured.headers?.["Content-Type"]).toBe("application/json");
    expect(JSON.parse(captured.body ?? "{}")).toEqual({
      pdf_url: "https://example.com/lease.pdf",
    });
  });

  it("maps 401 to DealDeskAuthError with the server message", async () => {
    mockFetch(async () =>
      jsonResponse(401, {
        error: { code: "invalid_token", message: "Token not recognized." },
      }),
    );
    const client = createDealDeskClient({
      apiKey: "dd_live_xxxxxxxxxxxxxxxxxxxxxxxx",
      apiUrl: "https://api.example.com",
      timeoutMs: 5000,
      debug: false,
    });
    await expect(client.get("/any")).rejects.toMatchObject({
      name: "DealDeskAuthError",
      status: 401,
      code: "invalid_token",
      message: "Token not recognized.",
    });
  });

  it("maps 429 to DealDeskRateLimitError and reads Retry-After", async () => {
    mockFetch(async () =>
      jsonResponse(
        429,
        { error: { code: "rate_limited", message: "Slow down." } },
        { "retry-after": "17" },
      ),
    );
    const client = createDealDeskClient({
      apiKey: "dd_live_xxxxxxxxxxxxxxxxxxxxxxxx",
      apiUrl: "https://api.example.com",
      timeoutMs: 5000,
      debug: false,
    });
    const err = (await client.get("/any").catch((e) => e)) as DealDeskRateLimitError;
    expect(err).toBeInstanceOf(DealDeskRateLimitError);
    expect(err.retryAfterSeconds).toBe(17);
  });

  it("maps other 5xx to DealDeskError with status + code", async () => {
    mockFetch(async () =>
      jsonResponse(500, {
        error: { code: "db_error", message: "Postgres exploded." },
      }),
    );
    const client = createDealDeskClient({
      apiKey: "dd_live_xxxxxxxxxxxxxxxxxxxxxxxx",
      apiUrl: "https://api.example.com",
      timeoutMs: 5000,
      debug: false,
    });
    const err = (await client.get("/any").catch((e) => e)) as DealDeskError;
    expect(err).toBeInstanceOf(DealDeskError);
    expect(err.status).toBe(500);
    expect(err.code).toBe("db_error");
  });

  it("throws DealDeskTimeoutError when the request is aborted", async () => {
    // Simulate a never-resolving fetch; the internal AbortController
    // should fire and we should get DealDeskTimeoutError.
    mockFetch((_input, init) => {
      return new Promise((_resolve, reject) => {
        const signal = init?.signal;
        if (signal) {
          signal.addEventListener("abort", () => {
            const err = new Error("aborted");
            err.name = "AbortError";
            reject(err);
          });
        }
      });
    });
    const client = createDealDeskClient({
      apiKey: "dd_live_xxxxxxxxxxxxxxxxxxxxxxxx",
      apiUrl: "https://api.example.com",
      timeoutMs: 50,
      debug: false,
    });
    const err = await client.get("/any").catch((e) => e);
    expect(err).toBeInstanceOf(DealDeskTimeoutError);
  });
});
