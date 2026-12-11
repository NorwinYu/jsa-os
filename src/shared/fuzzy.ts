/** Levenshtein distance, iterative with two rows. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min((current[j - 1] ?? 0) + 1, (previous[j] ?? 0) + 1, (previous[j - 1] ?? 0) + cost);
    }
    previous = current;
  }
  return previous[b.length] ?? Math.max(a.length, b.length);
}

/** Allow one typo for 3–5 character words, two for longer ones. */
export function fuzzyMatches(text: string, needle: string): boolean {
  const query = needle.trim().toLowerCase();
  if (query.length < 3) return false;
  const tolerance = query.length >= 6 ? 2 : query.length >= 4 ? 2 : 1;
  const haystack = text.toLowerCase();
  if (haystack.includes(query)) return true;
  const words = haystack.split(/[^a-z0-9]+/i).filter((word) => word.length >= 2);
  for (const word of words) {
    if (Math.abs(word.length - query.length) > tolerance) continue;
    if (editDistance(word, query) <= tolerance) return true;
  }
  return false;
}
