// Matching the original string keeps indices in its UTF-16 coordinate space.
export function literalSearch(query) {
  const needle = String(query ?? '');
  return needle ? new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu') : null;
}

export function* literalRanges(text, pattern, limit = Infinity) {
  if (!pattern) return;
  pattern.lastIndex = 0;
  for (let count = 0; count < limit; count++) {
    const match = pattern.exec(text);
    if (!match) return;
    yield { start: match.index, end: pattern.lastIndex };
  }
}
