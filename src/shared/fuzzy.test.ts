import { describe, expect, it } from 'vitest';
import { editDistance, fuzzyMatches } from './fuzzy';

describe('editDistance', () => {
  it('measures single-character edits', () => {
    expect(editDistance('kitten', 'sitting')).toBe(3);
    expect(editDistance('', 'abc')).toBe(3);
    expect(editDistance('same', 'same')).toBe(0);
  });
});

describe('fuzzyMatches', () => {
  it('matches substrings exactly', () => {
    expect(fuzzyMatches('Chapter Notes', 'notes')).toBe(true);
  });

  it('tolerates a typo in longer words', () => {
    expect(fuzzyMatches('settings', 'setings')).toBe(true);
    expect(fuzzyMatches('calendar', 'calender')).toBe(true);
  });

  it('rejects unrelated or too-short queries', () => {
    expect(fuzzyMatches('settings', 'zzz')).toBe(false);
    expect(fuzzyMatches('settings', 'se')).toBe(false);
  });
});
