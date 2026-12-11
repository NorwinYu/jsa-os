export interface TransportResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface NetTransport {
  fetch(options: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  }): Promise<TransportResponse>;
}

const toHeaders = (init?: HeadersInit): Record<string, string> => {
  const headers: Record<string, string> = {};
  if (!init) return headers;
  if (init instanceof Headers) {
    init.forEach((value, key) => {
      headers[key] = value;
    });
    return headers;
  }
  if (Array.isArray(init)) {
    for (const [key, value] of init) headers[key] = value;
    return headers;
  }
  return { ...(init as Record<string, string>) };
};

/**
 * Make `fetch` inside the container go through the kernel's `net.fetch` syscall.
 * Third-party libraries (pi-ai and friends) assume a normal fetch; the CSP forbids
 * direct network access in the sandbox, so we swap it for the governed syscall.
 */
export function installFetchBridge(transport: NetTransport): () => void {
  const original = globalThis.fetch;
  const bridged = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const response = await transport.fetch({
      url,
      method,
      headers: toHeaders(init?.headers),
      body: typeof init?.body === 'string' ? init.body : undefined,
    });
    return new Response(response.body, { status: response.status, headers: response.headers });
  };
  globalThis.fetch = bridged as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}
