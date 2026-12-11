import { describe, expect, it, vi } from 'vitest';
import { installFetchBridge, type NetTransport } from './net-bridge';

describe('installFetchBridge', () => {
  it('routes fetch through the transport and restores the original', async () => {
    const original = globalThis.fetch;
    const transport: NetTransport = {
      fetch: vi.fn(async () => ({ status: 201, headers: { 'x-test': '1' }, body: '{"ok":true}' })),
    };
    const restore = installFetchBridge(transport);
    try {
      const response = await fetch('https://example.com/api', { method: 'POST', body: 'hello' });
      expect(response.status).toBe(201);
      expect(await response.json()).toEqual({ ok: true });
      expect(transport.fetch).toHaveBeenCalledWith({
        url: 'https://example.com/api',
        method: 'POST',
        headers: {},
        body: 'hello',
      });
    } finally {
      restore();
    }
    expect(globalThis.fetch).toBe(original);
  });
});
