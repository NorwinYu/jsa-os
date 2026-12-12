import { path, sys } from '@js-anything/sdk';
import type { ToolSpec } from './types';

export const TOOL_SPECS: ToolSpec[] = [
  {
    name: 'read_file',
    description: '读取一个文本文件',
    parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  },
  {
    name: 'write_file',
    description: '写入一个文本文件（覆盖）',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string' }, content: { type: 'string' } },
      required: ['path', 'content'],
    },
  },
  {
    name: 'edit_file',
    description: '把文件里的 old 文本替换成 new',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string' }, old: { type: 'string' }, new: { type: 'string' } },
      required: ['path', 'old', 'new'],
    },
  },
  {
    name: 'install_app',
    description: '把一个包含 manifest.json 和 main.js 的目录安装为应用',
    parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  },
  {
    name: 'list_dir',
    description: '列出目录内容',
    parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  },
  {
    name: 'web_search',
    description: '联网搜索资料，返回标题、摘要和链接',
    parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  },
  {
    name: 'fetch_url',
    description: '抓取一个网页或接口，返回去掉标签后的文本（最多 4000 字）',
    parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] },
  },
];

const stripHtml = (html: string): string =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

interface SearchHit {
  title: string;
  snippet: string;
  url: string;
}

const duckDuckGo = async (query: string): Promise<SearchHit[]> => {
  const response = await sys.net.fetch({
    url: `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`,
    timeoutMs: 12000,
  });
  const data = JSON.parse(response.body) as {
    AbstractText?: string;
    AbstractURL?: string;
    Heading?: string;
    RelatedTopics?: { Text?: string; FirstURL?: string; Topics?: { Text?: string; FirstURL?: string }[] }[];
  };
  const hits: SearchHit[] = [];
  if (data.AbstractText) {
    hits.push({ title: data.Heading || query, snippet: data.AbstractText, url: data.AbstractURL ?? '' });
  }
  for (const topic of data.RelatedTopics ?? []) {
    const items = topic.Topics ?? [topic];
    for (const item of items) {
      if (item.Text && item.FirstURL) hits.push({ title: item.Text.slice(0, 80), snippet: item.Text, url: item.FirstURL });
      if (hits.length >= 6) break;
    }
    if (hits.length >= 6) break;
  }
  return hits;
};

const wikipedia = async (query: string): Promise<SearchHit[]> => {
  const response = await sys.net.fetch({
    url: `https://zh.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=5&format=json&origin=*`,
    timeoutMs: 12000,
  });
  const data = JSON.parse(response.body) as { query?: { search?: { title: string; snippet: string }[] } };
  return (data.query?.search ?? []).map((item) => ({
    title: item.title,
    snippet: stripHtml(item.snippet),
    url: `https://zh.wikipedia.org/wiki/${encodeURIComponent(item.title)}`,
  }));
};

const searx = async (query: string): Promise<SearchHit[]> => {
  let base = '';
  try {
    const config = JSON.parse(await sys.fs.readText('/home/.agent.json')) as { searxUrl?: string };
    base = (config.searxUrl ?? '').trim().replace(/\/+$/, '');
  } catch {
    base = '';
  }
  if (!base) return [];
  const response = await sys.net.fetch({
    url: `${base}/search?q=${encodeURIComponent(query)}&format=json`,
    timeoutMs: 12000,
  });
  const data = JSON.parse(response.body) as { results?: { title?: string; url?: string; content?: string }[] };
  return (data.results ?? [])
    .filter((item) => item.title && item.url)
    .map((item) => ({ title: item.title as string, url: item.url as string, snippet: stripHtml(item.content ?? '') }));
};

const webSearch = async (query: string): Promise<string> => {
  const errors: string[] = [];
  for (const engine of [searx, duckDuckGo, wikipedia]) {
    try {
      const hits = await engine(query);
      if (hits.length > 0) {
        return hits
          .slice(0, 6)
          .map((hit, index) => `${index + 1}. ${hit.title}\n   ${hit.snippet.slice(0, 220)}\n   ${hit.url}`)
          .join('\n');
      }
      errors.push(`${engine.name}: 无结果`);
    } catch (err) {
      errors.push(`${engine.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return `没有搜到结果（${errors.join('；')}）`;
};

export const runTool = async (name: string, args: Record<string, unknown>): Promise<string> => {
  const target = typeof args['path'] === 'string' ? path.normalize(args['path']) : '';
  switch (name) {
    case 'read_file':
      return await sys.fs.readText(target);
    case 'write_file':
      await sys.fs.writeText(target, String(args['content'] ?? ''));
      return `已写入 ${target}`;
    case 'edit_file': {
      const before = await sys.fs.readText(target);
      const old = String(args['old'] ?? '');
      if (!old || !before.includes(old)) return '没有找到要替换的文本';
      await sys.fs.writeText(target, before.replace(old, String(args['new'] ?? '')));
      return `已修改 ${target}`;
    }
    case 'install_app': {
      const manifest = await sys.images.install(target);
      return `已安装应用 ${manifest.name}（${manifest.id}）`;
    }
    case 'web_search':
      return await webSearch(String(args['query'] ?? '').trim());
    case 'fetch_url': {
      const url = String(args['url'] ?? '');
      if (!/^https?:\/\//.test(url)) return '只支持 http(s) 链接';
      const response = await sys.net.fetch({ url, timeoutMs: 15000 });
      return stripHtml(response.body).slice(0, 4000) || '（空响应）';
    }
    case 'list_dir': {
      const entries = await sys.fs.readdir(target || '/home');
      return entries.map((entry) => `${entry.type === 'dir' ? 'd' : '-'} ${entry.name}`).join('\n');
    }
    default:
      return `未知工具 ${name}`;
  }
};
