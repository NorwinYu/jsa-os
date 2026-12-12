import { describe, expect, it } from 'vitest';
import { isAllowedUrl, isHostAllowed } from './net';

describe('isHostAllowed', () => {
  it('lets a manifest opt into every host with *', () => {
    expect(isHostAllowed(['*'], 'example.com')).toBe(true);
    expect(isHostAllowed(['*'], 'api.deepseek.com')).toBe(true);
    expect(isHostAllowed(['api.deepseek.com'], 'example.com')).toBe(false);
  });

  it('matches exact hosts case-insensitively', () => {
    expect(isHostAllowed(['example.com'], 'example.com')).toBe(true);
    expect(isHostAllowed(['Example.COM'], 'example.com')).toBe(true);
    expect(isHostAllowed(['example.com'], 'api.example.com')).toBe(false);
  });

  it('matches wildcard subdomains', () => {
    expect(isHostAllowed(['*.openai.com'], 'api.openai.com')).toBe(true);
    expect(isHostAllowed(['*.openai.com'], 'openai.com')).toBe(true);
    expect(isHostAllowed(['*.openai.com'], 'evił.openai.com.example')).toBe(false);
  });

  it('ignores blank patterns', () => {
    expect(isHostAllowed(['', '  '], 'example.com')).toBe(false);
  });
});

describe('isAllowedUrl', () => {
  it('requires https except for loopback', () => {
    expect(isAllowedUrl(['example.com'], 'https://example.com/a')).toBe(true);
    expect(isAllowedUrl(['example.com'], 'http://example.com/a')).toBe(false);
    expect(isAllowedUrl(['localhost'], 'http://localhost:3000/')).toBe(true);
  });

  it('rejects unknown hosts and malformed urls', () => {
    expect(isAllowedUrl(['example.com'], 'https://evil.example.org/')).toBe(false);
    expect(isAllowedUrl(['example.com'], 'file:///etc/passwd')).toBe(false);
    expect(isAllowedUrl(['example.com'], 'not a url')).toBe(false);
  });
});
