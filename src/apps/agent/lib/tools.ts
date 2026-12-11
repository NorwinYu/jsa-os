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
];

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
    case 'list_dir': {
      const entries = await sys.fs.readdir(target || '/home');
      return entries.map((entry) => `${entry.type === 'dir' ? 'd' : '-'} ${entry.name}`).join('\n');
    }
    default:
      return `未知工具 ${name}`;
  }
};
