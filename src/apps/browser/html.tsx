import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { sys } from '@js-anything/sdk';

/**
 * A deliberately small HTML renderer.
 *
 * Pages are parsed with DOMParser, reduced to a whitelisted tree and rendered
 * as React elements. Scripts, styles, forms and embeds never make it into the
 * tree, so a page can look like a page without running host code.
 */

type HNode =
  | { kind: 'text'; text: string }
  | { kind: 'el'; tag: string; href?: string; alt?: string; src?: string; children: HNode[] };

const ALLOWED = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'br',
  'hr',
  'ul',
  'ol',
  'li',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'code',
  'pre',
  'blockquote',
  'a',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'figure',
  'figcaption',
  'div',
  'span',
  'section',
  'article',
  'header',
  'footer',
  'main',
  'aside',
  'nav',
  'dl',
  'dt',
  'dd',
  'small',
  'mark',
  'sup',
  'sub',
]);

const BLOCK = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'main', 'figure', 'blockquote', 'pre', 'table', 'ul', 'ol', 'dl']);

const SKIP = new Set(['script', 'style', 'head', 'meta', 'link', 'noscript', 'template']);

function convert(node: Node): HNode[] {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? '';
    return text === '' ? [] : [{ kind: 'text', text }];
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return [];
  const element = node as HTMLElement;
  const tag = element.tagName.toLowerCase();
  if (SKIP.has(tag)) return [];
  const children: HNode[] = [];
  for (const child of Array.from(element.childNodes)) children.push(...convert(child));
  if (tag === 'img') {
    return [
      {
        kind: 'el',
        tag: 'img',
        alt: element.getAttribute('alt') ?? '',
        src: element.getAttribute('src') ?? undefined,
        children: [],
      },
    ];
  }
  if (tag === 'br' || tag === 'hr') return [{ kind: 'el', tag, children: [] }];
  if (!ALLOWED.has(tag)) return children;
  if (tag === 'a') {
    return [{ kind: 'el', tag, href: element.getAttribute('href') ?? undefined, children }];
  }
  return [{ kind: 'el', tag, children }];
}

function collectText(nodes: HNode[], out: string[]): void {
  for (const node of nodes) {
    if (node.kind === 'text') {
      out.push(node.text);
      continue;
    }
    if (node.tag === 'br') {
      out.push('\n');
      continue;
    }
    if (node.tag === 'img') {
      out.push(node.alt ?? '');
      continue;
    }
    const block = BLOCK.has(node.tag) || /^h[1-6]$/.test(node.tag) || node.tag === 'li';
    if (block && out.length > 0 && !out[out.length - 1]!.endsWith('\n')) out.push('\n');
    collectText(node.children, out);
    if (block) out.push('\n');
  }
}

export interface ParsedHtml {
  title: string;
  text: string;
  nodes: HNode[];
}

export function parseHtml(source: string): ParsedHtml {
  const doc = new DOMParser().parseFromString(source, 'text/html');
  const nodes = convert(doc.body);
  const chunks: string[] = [];
  collectText(nodes, chunks);
  const text = chunks
    .join('')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { title: doc.title.trim() || '未命名页面', text, nodes };
}

/** Resolve a link against the page it appeared on. */
export function resolveHref(base: string, href: string): string | null {
  const target = href.trim();
  if (target === '' || target.startsWith('#')) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return target;
  if (target.startsWith('/')) {
    return base.startsWith('jsa://') ? `jsa://${target}` : target;
  }
  const withoutQuery = base.replace(/[?#].*$/, '');
  const slash = withoutQuery.lastIndexOf('/');
  const dir = slash >= 0 ? withoutQuery.slice(0, slash) : withoutQuery;
  const segments = dir.split('/');
  for (const part of target.replace(/[?#].*$/, '').split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') segments.pop();
    else segments.push(part);
  }
  return segments.join('/');
}

interface RenderOptions {
  base: string;
  onNavigate: (target: string) => void;
  needle: string;
  current: number;
  images: Record<string, string>;
}

function highlight(text: string, needle: string, options: RenderOptions, counter: { value: number }): ReactNode {
  if (needle === '') return text;
  const lower = text.toLowerCase();
  const target = needle.toLowerCase();
  const parts: ReactNode[] = [];
  let cursor = 0;
  let at = lower.indexOf(target);
  let key = 0;
  while (at >= 0) {
    if (at > cursor) parts.push(text.slice(cursor, at));
    const isCurrent = counter.value === options.current;
    counter.value += 1;
    parts.push(
      <mark key={`m-${key}`} className={`browser-hit${isCurrent ? ' is-current' : ''}`}>
        {text.slice(at, at + needle.length)}
      </mark>,
    );
    key += 1;
    cursor = at + needle.length;
    at = lower.indexOf(target, cursor);
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts.length === 0 ? text : parts;
}

function renderNodes(nodes: HNode[], options: RenderOptions, counter: { value: number }, depth = 0): ReactNode[] {
  return nodes.map((node, index) => {
    if (node.kind === 'text') return <span key={index}>{highlight(node.text, options.needle, options, counter)}</span>;
    const children = renderNodes(node.children, options, counter, depth + 1);
    const key = `${depth}-${index}`;
    switch (node.tag) {
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6':
        return (
          <div key={key} className={`browser-h browser-${node.tag}`}>
            {children}
          </div>
        );
      case 'p':
        return (
          <p key={key} className="browser-p">
            {children}
          </p>
        );
      case 'br':
        return <br key={key} />;
      case 'hr':
        return <hr key={key} className="browser-hr" />;
      case 'ul':
        return (
          <ul key={key} className="browser-ul">
            {children}
          </ul>
        );
      case 'ol':
        return (
          <ol key={key} className="browser-ol">
            {children}
          </ol>
        );
      case 'li':
        return (
          <li key={key} className="browser-li">
            {children}
          </li>
        );
      case 'blockquote':
        return (
          <blockquote key={key} className="browser-quote">
            {children}
          </blockquote>
        );
      case 'pre':
        return (
          <pre key={key} className="browser-pre">
            {children}
          </pre>
        );
      case 'code':
        return (
          <code key={key} className="browser-code">
            {children}
          </code>
        );
      case 'strong':
      case 'b':
        return <strong key={key}>{children}</strong>;
      case 'em':
      case 'i':
        return <em key={key}>{children}</em>;
      case 'u':
        return <u key={key}>{children}</u>;
      case 's':
        return <s key={key}>{children}</s>;
      case 'small':
        return (
          <small key={key} className="browser-small">
            {children}
          </small>
        );
      case 'mark':
        return (
          <mark key={key} className="browser-mark">
            {children}
          </mark>
        );
      case 'a': {
        const target = node.href ? resolveHref(options.base, node.href) : null;
        if (target === null) return <span key={key}>{children}</span>;
        return (
          <button
            key={key}
            type="button"
            className="browser-link"
            title={target}
            onClick={() => options.onNavigate(target)}
          >
            {children}
          </button>
        );
      }
      case 'img': {
        const source = node.src ? resolveHref(options.base, node.src) : null;
        const url = source ? options.images[source] : undefined;
        if (url) {
          return <img key={key} className="browser-img-real" src={url} alt={node.alt ?? ''} draggable={false} />;
        }
        return (
          <span key={key} className="browser-img">
            🖼 {node.alt || 'image'}
          </span>
        );
      }
      case 'table':
        return (
          <table key={key} className="browser-table">
            <tbody>{children}</tbody>
          </table>
        );
      case 'thead':
      case 'tbody':
      case 'tfoot':
        return <>{children}</>;
      case 'tr':
        return <tr key={key}>{children}</tr>;
      case 'th':
        return (
          <th key={key} className="browser-th">
            {children}
          </th>
        );
      case 'td':
        return (
          <td key={key} className="browser-td">
            {children}
          </td>
        );
      case 'dl':
        return (
          <dl key={key} className="browser-dl">
            {children}
          </dl>
        );
      case 'dt':
        return (
          <dt key={key} className="browser-dt">
            {children}
          </dt>
        );
      case 'dd':
        return (
          <dd key={key} className="browser-dd">
            {children}
          </dd>
        );
      default:
        return (
          <div key={key} className={`browser-block browser-${node.tag}`}>
            {children}
          </div>
        );
    }
  });
}

export interface HtmlViewProps {
  source: string;
  base: string;
  needle?: string;
  current?: number;
  onNavigate: (target: string) => void;
}

export function HtmlView({ source, base, needle = '', current = 0, onNavigate }: HtmlViewProps): React.ReactElement {
  const parsed = useMemo(() => parseHtml(source), [source]);
  const [images, setImages] = useState<Record<string, string>>({});

  useEffect(() => {
    const targets = new Set<string>();
    const visit = (nodes: HNode[]): void => {
      for (const node of nodes) {
        if (node.kind !== 'el') continue;
        if (node.tag === 'img' && node.src) {
          const resolved = resolveHref(base, node.src);
          if (resolved && resolved.startsWith('jsa://')) targets.add(resolved);
        }
        visit(node.children);
      }
    };
    visit(parsed.nodes);
    let cancelled = false;
    void (async () => {
      const next: Record<string, string> = {};
      for (const target of targets) {
        try {
          const bytes = await sys.fs.readFile(target.slice('jsa://'.length));
          next[target] = URL.createObjectURL(new Blob([bytes.slice()], { type: 'image/png' }));
        } catch {
          // Missing image keeps the placeholder.
        }
      }
      if (!cancelled && Object.keys(next).length > 0) setImages(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [parsed, base]);

  const counter = { value: 0 };
  const options: RenderOptions = { base, onNavigate, needle, current, images };
  return <div className="browser-doc">{renderNodes(parsed.nodes, options, counter)}</div>;
}
