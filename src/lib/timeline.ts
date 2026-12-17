/** Newest first, then the first `keep` are shown and the rest sit behind a toggle. */
export function splitTimeline<T extends { year: string }>(items: T[], keep = 6): { recent: T[]; older: T[] } {
  const first = Number.parseInt(items[0]?.year ?? "", 10);
  const last = Number.parseInt(items[items.length - 1]?.year ?? "", 10);
  const ordered = Number.isFinite(first) && Number.isFinite(last) && first < last ? [...items].reverse() : items;
  return { recent: ordered.slice(0, keep), older: ordered.slice(keep) };
}

/**
 * Runs of entries that share a year, in the order given — "2025" printed once
 * above its four roles instead of four times down the margin. Only
 * neighbouring entries merge, so a list that isn't sorted by year keeps its
 * order rather than being reshuffled.
 */
export function groupByYear<T extends { year: string }>(items: T[]): { year: string; items: T[] }[] {
  const groups: { year: string; items: T[] }[] = [];
  for (const item of items) {
    const year = item.year.trim();
    const last = groups[groups.length - 1];
    if (last && last.year === year) last.items.push(item);
    else groups.push({ year, items: [item] });
  }
  return groups;
}
