/**
 * DealDesk API client for the MCP server.
 *
 * Thin fetch wrapper that:
 *   - attaches the bearer token from DEALDESK_API_KEY on every request;
 *   - maps HTTP status codes to typed error classes the tool handlers
 *     can switch on (auth, rate-limit, upstream, timeout);
 *   - honors a configurable per-request timeout via AbortController;
 *   - writes diagnostic lines to stderr when DEALDESK_DEBUG=true
 *     (stdout is reserved for the MCP transport).
 *
 * Errors surface as subclasses of DealDeskError so handlers can render
 * actionable messages back to the MCP client (Claude Desktop etc.).
 */

const USER_AGENT = "dealdesk-mcp/0.1.0-stub (+https://github.com/aframe915/dealdesk-mcp)";

export interface DealDeskClientOptions {
  apiKey: string | undefined;
  apiUrl: string;
  timeoutMs: number;
  debug: boolean;
}

export interface DealDeskClient {
  readonly apiUrl: string;
  readonly hasApiKey: boolean;
  get<T>(path: string, query?: Record<string, string | number>): Promise<T>;
  post<T>(path: string, body: unknown): Promise<T>;
}

export class DealDeskError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = "DealDeskError";
  }
}

export class DealDeskAuthError extends DealDeskError {
  constructor(
    message: string = "DealDesk API key is missing or invalid.",
    status: number = 401,
    code: string = "unauthorized",
  ) {
    super(status, code, message);
    this.name = "DealDeskAuthError";
  }
}

export class DealDeskRateLimitError extends DealDeskError {
  constructor(public retryAfterSeconds: number | null, message: string) {
    super(429, "rate_limited", message);
    this.name = "DealDeskRateLimitError";
  }
}

export class DealDeskTimeoutError extends DealDeskError {
  constructor(timeoutMs: number) {
    super(0, "timeout", `DealDesk API did not respond within ${timeoutMs}ms.`);
    this.name = "DealDeskTimeoutError";
  }
}

export class NotImplementedError extends DealDeskError {
  constructor(what: string) {
    super(501, "not_implemented", `${what} is not implemented yet.`);
    this.name = "NotImplementedError";
  }
}

export function createDealDeskClient(
  options: DealDeskClientOptions,
): DealDeskClient {
  const { apiKey, apiUrl, timeoutMs, debug } = options;
  const baseUrl = apiUrl.replace(/\/+$/, "");

  const logStderr = (msg: string): void => {
    if (debug) process.stderr.write(`[dealdesk-client] ${msg}\n`);
  };

  const assertAuth = (): string => {
    if (!apiKey) {
      throw new DealDeskAuthError(
        "DEALDESK_API_KEY is not set. Configure it in your MCP client's " +
          "env block. See https://github.com/aframe915/dealdesk-mcp#install.",
      );
    }
    return apiKey;
  };

  const request = async <T>(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
    query?: Record<string, string | number>,
  ): Promise<T> => {
    const key = assertAuth();
    const url = new URL(
      path.startsWith("/") ? path.slice(1) : path,
      baseUrl + "/",
    );
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        url.searchParams.set(k, String(v));
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const headers: Record<string, string> = {
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";

    logStderr(`${method} ${url.toString()}`);
    let response: Response;
    try {
      response = await fetch(url.toString(), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof Error && err.name === "AbortError") {
        throw new DealDeskTimeoutError(timeoutMs);
      }
      throw new DealDeskError(
        0,
        "network_error",
        `Network error calling DealDesk: ${
          err instanceof Error ? err.message : "unknown"
        }`,
      );
    }
    clearTimeout(timer);

    const contentLength = response.headers.get("content-length");
    let payload: unknown = null;
    if (contentLength !== "0" && response.status !== 204) {
      try {
        payload = await response.json();
      } catch {
        // Leave payload null; we'll throw a plain status error below.
      }
    }

    if (!response.ok) {
      const errBody = isErrorEnvelope(payload) ? payload.error : null;
      const code = errBody?.code ?? `http_${response.status}`;
      const message =
        errBody?.message ?? `DealDesk API returned HTTP ${response.status}.`;

      if (response.status === 401 || response.status === 403) {
        throw new DealDeskAuthError(message, response.status, code);
      }
      if (response.status === 429) {
        const retry = response.headers.get("retry-after");
        const retrySecs = retry ? parseInt(retry, 10) : null;
        throw new DealDeskRateLimitError(
          Number.isFinite(retrySecs) ? retrySecs : null,
          message,
        );
      }
      throw new DealDeskError(response.status, code, message, payload);
    }

    return payload as T;
  };

  return {
    apiUrl: baseUrl,
    hasApiKey: Boolean(apiKey),
    get<T>(path: string, query?: Record<string, string | number>): Promise<T> {
      return request<T>("GET", path, undefined, query);
    },
    post<T>(path: string, body: unknown): Promise<T> {
      return request<T>("POST", path, body);
    },
  };
}

interface ErrorEnvelope {
  error: { code?: string; message?: string };
}

function isErrorEnvelope(x: unknown): x is ErrorEnvelope {
  return (
    typeof x === "object" &&
    x !== null &&
    "error" in x &&
    typeof (x as ErrorEnvelope).error === "object" &&
    (x as ErrorEnvelope).error !== null
  );
}
