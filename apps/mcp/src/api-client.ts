export class ApiHttpError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiHttpError';
  }
}

export interface EduMindApiClient {
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body: unknown): Promise<T>;
}

/**
 * Thin RBAC-preserving API client for the MCP server.
 * Always forwards the caller's personal JWT (`EDUMIND_USER_TOKEN`) so backend
 * RBAC and CourseAccessGuard remain the single source of truth (prevents Confused Deputy).
 */
export class HttpEduMindApiClient implements EduMindApiClient {
  constructor(
    private readonly baseUrl: string,
    private readonly userToken: string,
    private readonly timeoutMs = 15_000,
  ) {}

  async get<T>(path: string): Promise<T> {
    return this.request<T>('GET', path);
  }

  async post<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>('POST', path, body);
  }

  private async request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    if (!this.userToken) {
      throw new ApiHttpError(
        401,
        'UNAUTHORIZED',
        'EDUMIND_USER_TOKEN is not configured. Provide a valid user JWT to invoke MCP tools.',
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const url = `${this.baseUrl.replace(/\/$/, '')}${path}`;
      const res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${this.userToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;

      if (!res.ok) {
        const code = String(payload.code ?? (res.status === 403 ? 'FORBIDDEN' : 'API_ERROR'));
        const message = Array.isArray(payload.message)
          ? payload.message.join('; ')
          : String(payload.message ?? res.statusText);
        throw new ApiHttpError(res.status, code, message);
      }

      return payload as T;
    } finally {
      clearTimeout(timer);
    }
  }
}
