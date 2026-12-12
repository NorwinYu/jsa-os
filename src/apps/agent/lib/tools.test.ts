import { beforeEach, describe, expect, it, vi } from 'vitest';

const state: { config: string; responses: Map<string, string> } = { config: '{}', responses: new Map() };

vi.mock('@js-anything/sdk', () => ({
  sys: {
    fs: {
      readText: async (path: string) => {
        if (path === '/home/.agent.json') return state.config;
        throw new Error('ENOENT');
      },
    },
    net: {
      fetch: async ({ url }: { url: string }) => {
        const body = state.responses.get(url.split('?')[0] as string) ?? state.responses.get(url);
        if (body === undefined) throw new Error(`no route ${url}`);
        return { status: 200, headers: {}, body };
      },
    },
  },
  path: { normalize: (value: string) => value },
}));

const { runTool } = await import('./tools');

describe('web_search', () => {
  beforeEach(() => {
    state.responses.clear();
    state.config = '{}';
  });

  it('uses the configured SearXNG endpoint first', async () => {
    state.config = JSON.stringify({ searxUrl: 'https://searx.example' });
    state.responses.set(
      'https://searx.example/search',
      JSON.stringify({ results: [{ title: 'DeepSeek', url: 'https://example.com/ds', content: 'An AI lab' }] }),
    );
    const result = await runTool('web_search', { query: 'deepseek' });
    expect(result).toContain('DeepSeek');
    expect(result).toContain('https://example.com/ds');
  });

  it('reports every backend that failed', async () => {
    const result = await runTool('web_search', { query: 'anything' });
    expect(result).toContain('没有搜到结果');
    expect(result).toContain('duckDuckGo');
    expect(result).toContain('wikipedia');
  });
});
