/**
 * Minimal DealDesk API client skeleton.
 *
 * Phase 0: structure only. The methods here throw "not implemented"
 * until Phase 1 Week 1 wires them to api.dealdesk.com.
 */

export interface DealDeskClientOptions {
  apiKey: string | undefined;
  apiUrl: string;
  timeoutMs: number;
  debug: boolean;
}

export interface DealDeskClient {
  readonly apiUrl: string;
  readonly hasApiKey: boolean;

  /**
   * Perform an authenticated GET against the DealDesk API.
   * Phase 0: throws NotImplementedError.
   */
  get<T>(path: string, query?: Record<string, string | number>): Promise<T>;

  /**
   * Perform an authenticated POST against the DealDesk API.
   * Phase 0: throws NotImplementedError.
   */
  post<T>(path: string, body: unknown): Promise<T>;
}

export class NotImplementedError extends Error {
  constructor(what: string) {
    super(`${what} is not implemented in the Phase 0 stub.`);
    this.name = "NotImplementedError";
  }
}

export class DealDeskAuthError extends Error {
  constructor(message = "DealDesk API key is missing or invalid.") {
    super(message);
    this.name = "DealDeskAuthError";
  }
}

export function createDealDeskClient(
  options: DealDeskClientOptions,
): DealDeskClient {
  const { apiKey, apiUrl } = options;

  const assertAuth = (): string => {
    if (!apiKey) {
      throw new DealDeskAuthError(
        "DEALDESK_API_KEY is not set. Configure it in your MCP client's " +
          "env block. See README for Claude Desktop / ChatGPT / Cursor " +
          "examples.",
      );
    }
    return apiKey;
  };

  return {
    apiUrl,
    hasApiKey: Boolean(apiKey),

    async get<T>(
      _path: string,
      _query?: Record<string, string | number>,
    ): Promise<T> {
      assertAuth();
      throw new NotImplementedError("DealDeskClient.get");
    },

    async post<T>(_path: string, _body: unknown): Promise<T> {
      assertAuth();
      throw new NotImplementedError("DealDeskClient.post");
    },
  };
}
