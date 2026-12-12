import { useEffect, useMemo, useRef, useState } from 'react';
import type { Kernel } from '../kernel/kernel';
import type { Manifest } from '../shared/protocol';
import type { Shell } from './shell';
import { loadSearchIndex } from './search-index';
import { fuzzyMatches } from '../shared/fuzzy';
import { evaluate as evaluateMath, CalcError } from '../apps/calculator/logic';
import { UNITS, convert, format as formatUnit, type Category } from '../apps/converter/logic';
import { tr, type Language } from '../shared/i18n';

interface SpotlightProps {
  kernel: Kernel;
  shell: Shell;
  apps: Manifest[];
  language: Language;
  onClose: () => void;
}

interface Hit {
  kind: 'app' | 'file' | 'content' | 'calc';
  id: string;
  title: string;
  subtitle: string;
  parts?: { text: string; mark: boolean }[];
  open: () => void;
}



export function Spotlight({ kernel, shell, apps, language, onClose }: SpotlightProps) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [files, setFiles] = useState<string[]>([]);
  const [contents, setContents] = useState<{ title: string; detail: string; appId: string }[]>([]);
  const [textIndex, setTextIndex] = useState<{ path: string; text: string }[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const label = (appId: string): string => {
      const manifest = apps.find((item) => item.id === appId);
      if (!manifest) return appId;
      return language === 'en' && manifest.nameEn ? manifest.nameEn : manifest.name;
    };
    void loadSearchIndex(kernel, label).then((items) => {
      setFiles(items.filter((item) => item.kind === 'file').map((item) => item.detail));
      setTextIndex(
        items
          .filter((item) => item.text)
          .map((item) => ({ path: item.detail, text: item.text ?? '' })),
      );
      setContents(
        items
          .filter((item) => item.kind === 'content' && item.appId)
          .map((item) => ({ title: item.title, detail: item.detail, appId: item.appId as string })),
      );
    });
  }, [kernel, apps, language]);

  const hits = useMemo<Hit[]>(() => {
    const needle = query.trim().toLowerCase();
    const appHits = apps
      .filter((app) =>
        needle === ''
          ? true
          : app.name.toLowerCase().includes(needle) ||
            (app.nameEn ?? '').toLowerCase().includes(needle) ||
            app.id.includes(needle) ||
            fuzzyMatches(`${app.nameEn ?? ''} ${app.id}`, needle),
      )
      .slice(0, 5)
      .map((app) => ({
        kind: 'app' as const,
        id: `app-${app.id}`,
        title: language === 'en' && app.nameEn ? app.nameEn : app.name,
        subtitle: tr(language, 'spot.apps'),
        open: () => {
          shell.launch(app.id);
          onClose();
        },
      }));
    const contentHits = contents
      .filter((item) => needle !== '' && (item.title.toLowerCase().includes(needle) || item.detail.toLowerCase().includes(needle)))
      .slice(0, 8)
      .map((item) => ({
        kind: 'content' as const,
        id: `content-${item.appId}-${item.title}`,
        title: item.title,
        subtitle: item.detail,
        open: () => {
          shell.launch(item.appId);
          onClose();
        },
      }));
    const fileHits = files
      .filter(
        (path) =>
          path.toLowerCase().includes(needle) ||
          fuzzyMatches(path.slice(path.lastIndexOf('/') + 1), needle) ||
          textIndex.some((entry) => entry.path === path && entry.text.toLowerCase().includes(needle)),
      )
      .slice(0, 8)
      .map((path) => {
        const body = textIndex.find((entry) => entry.path === path)?.text ?? '';
        const at = needle === '' ? -1 : body.toLowerCase().indexOf(needle);
        const snippet =
          at < 0
            ? ''
            : `${at > 16 ? '…' : ''}${body.slice(Math.max(0, at - 16), at + needle.length + 24).replace(/\s+/g, ' ')}${at + needle.length + 24 < body.length ? '…' : ''}`;
        const parts: { text: string; mark: boolean }[] = [];
        if (snippet !== '') {
          const haystack = snippet.toLowerCase();
          let cursor = 0;
          for (;;) {
            const found = haystack.indexOf(needle, cursor);
            if (found < 0 || needle === '') break;
            if (found > cursor) parts.push({ text: snippet.slice(cursor, found), mark: false });
            parts.push({ text: snippet.slice(found, found + needle.length), mark: true });
            cursor = found + needle.length;
          }
          if (cursor < snippet.length) parts.push({ text: snippet.slice(cursor), mark: false });
        }
        return {
          kind: 'file' as const,
          id: `file-${path}`,
          title: path.slice(path.lastIndexOf('/') + 1),
          subtitle: snippet === '' ? path : `${path} · ${snippet}`,
          parts: snippet === '' ? undefined : [{ text: `${path} · `, mark: false }, ...parts],
          open: () => {
            void kernel.openPathAsShell(path).catch(() => undefined);
            onClose();
          },
        };
      });
    const calcHits: Hit[] = [];
    const unitMatch = /^(-?\d+(?:\.\d+)?)\s*([a-z°]+)\s*(?:in|to|->|→)\s*([a-z°]+)$/i.exec(query.trim());
    if (unitMatch) {
      const value = Number(unitMatch[1]);
      const fromId = (unitMatch[2] ?? '').replace(/°/g, '').toLowerCase();
      const toId = (unitMatch[3] ?? '').replace(/°/g, '').toLowerCase();
      for (const [category, list] of Object.entries(UNITS) as [Category, typeof UNITS.length][]) {
        const from = list.find((unit) => unit.id === fromId);
        const to = list.find((unit) => unit.id === toId);
        if (!from || !to) continue;
        const result = formatUnit(convert(category, value, from, to));
        calcHits.push({
          kind: 'calc',
          id: 'unit-result',
          title: result,
          subtitle: `${value} ${language === 'en' ? from.labelEn : from.labelZh} = ${result} ${
            language === 'en' ? to.labelEn : to.labelZh
          } · ${tr(language, 'spot.calcCopy')}`,
          open: () => {
            kernel.clipboardWrite(0, result);
            void navigator.clipboard?.writeText(result).catch(() => undefined);
            onClose();
          },
        });
        break;
      }
    }
    if (calcHits.length === 0 && needle !== '' && /^[0-9+\-*/^().%×÷πe\s]+$/i.test(query.trim()) && /[+\-*/^×÷%]/.test(query)) {
      try {
        const normalized = query.trim().replace(/\*/g, '×').replace(/\//g, '÷');
        const value = evaluateMath(normalized);
        const text = String(Number(value.toPrecision(12)));
        calcHits.push({
          kind: 'calc',
          id: 'calc-result',
          title: text,
          subtitle: `${query.trim()} = ${tr(language, 'spot.calcCopy')}`,
          open: () => {
            kernel.clipboardWrite(0, text);
            void navigator.clipboard?.writeText(text).catch(() => undefined);
            onClose();
          },
        });
      } catch (err) {
        if (!(err instanceof CalcError)) throw err;
      }
    }

    const recentHits =
      needle === ''
        ? recent.map((path) => ({
            kind: 'file' as const,
            id: `recent-${path}`,
            title: path.slice(path.lastIndexOf('/') + 1),
            subtitle: `${path} · ${tr(language, 'spot.recent')}`,
            open: () => {
              void kernel.openPathAsShell(path).catch(() => undefined);
              onClose();
            },
          }))
        : [];
    return [...calcHits, ...recentHits, ...appHits, ...contentHits, ...fileHits];
  }, [apps, files, contents, textIndex, recent, language, query, kernel, onClose, shell]);

  useEffect(() => {
    void (async () => {
      try {
        const parsed = JSON.parse(new TextDecoder().decode(await kernel.vfs.readFile('/home/最近文档.json'))) as string[];
        if (Array.isArray(parsed)) setRecent(parsed.filter((item) => typeof item === 'string').slice(0, 5));
      } catch {
        setRecent([]);
      }
    })();
  }, [kernel]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  const run = (hit: Hit | undefined): void => {
    if (hit) hit.open();
  };

  return (
    <div className="spotlight-backdrop" onPointerDown={onClose}>
      <div className="spotlight" onPointerDown={(event) => event.stopPropagation()}>
        <input
          ref={inputRef}
          className="spotlight-input"
          value={query}
          placeholder={tr(language, 'spot.placeholder')}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              onClose();
            } else if (event.key === 'ArrowDown') {
              event.preventDefault();
              setCursor((value) => Math.min(hits.length - 1, value + 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setCursor((value) => Math.max(0, value - 1));
            } else if (event.key === 'Enter') {
              event.preventDefault();
              run(hits[cursor]);
            }
          }}
        />
        <div className="spotlight-results">
          {hits.length === 0 ? (
            <div className="spotlight-empty">{tr(language, 'spot.empty')}</div>
          ) : (
            (() => {
              const sectionOf = (hit: Hit): string =>
                hit.kind === 'calc'
                  ? 'calc'
                  : hit.id.startsWith('recent-')
                    ? 'recent'
                    : hit.kind;
              const order: string[] = [];
              for (const hit of hits) {
                const key = sectionOf(hit);
                if (!order.includes(key)) order.push(key);
              }
              return order.map((key) => (
                <div key={key} className="spotlight-section">
                  <div className="spotlight-section-title">
                    {tr(language, `spot.section.${key}`)}
                  </div>
                  {hits.map((hit, index) =>
                    sectionOf(hit) === key ? (
                      <button
                        type="button"
                        key={hit.id}
                        className={`spotlight-hit${index === cursor ? ' is-active' : ''}`}
                        onMouseEnter={() => setCursor(index)}
                        onClick={() => run(hit)}
                      >
                        <span className={`spotlight-kind kind-${key}`}>
                          {key === 'calc' ? '=' : key === 'app' ? 'APP' : key === 'recent' ? '↺' : key === 'content' ? '¶' : 'FILE'}
                        </span>
                        <span className="spotlight-title">{hit.title}</span>
                        <span className="spotlight-subtitle">
                          {hit.parts
                            ? hit.parts.map((part, partIndex) =>
                                part.mark ? (
                                  <mark key={partIndex} className="spotlight-mark">
                                    {part.text}
                                  </mark>
                                ) : (
                                  <span key={partIndex}>{part.text}</span>
                                ),
                              )
                            : hit.subtitle}
                        </span>
                      </button>
                    ) : null,
                  )}
                </div>
              ));
            })()
          )}
        </div>
        <div className="spotlight-footer">
          <span>{tr(language, 'spot.keys')}</span>
          <span className="spotlight-footer-kind">{hits.length} {tr(language, 'spot.results')}</span>
        </div>
      </div>
    </div>
  );
}
