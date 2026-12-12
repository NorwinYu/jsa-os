/** Host allowlists for `net.fetch`: `example.com` matches exactly, `*.example.com` matches subdomains. */
export const isHostAllowed = (patterns: readonly string[], host: string): boolean => {
  const needle = host.toLowerCase();
  for (const pattern of patterns) {
    const value = pattern.trim().toLowerCase();
    if (!value) continue;
    if (value === '*') return true;
    if (value === needle) return true;
    if (value.startsWith('*.')) {
      const suffix = value.slice(2);
      if (needle === suffix || needle.endsWith(`.${suffix}`)) return true;
    }
  }
  return false;
};

export interface NetRequest {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  stream?: boolean;
  timeoutMs?: number;
}

export const isAllowedUrl = (patterns: readonly string[], url: string): boolean => {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.protocol === 'http:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
      return false;
    }
    return isHostAllowed(patterns, parsed.hostname);
  } catch {
    return false;
  }
};
