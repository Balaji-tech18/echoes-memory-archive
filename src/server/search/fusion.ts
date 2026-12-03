// Reciprocal Rank Fusion (design.md §11.3, P11): score(m) = Σ 1 / (k + rank), ranks starting at 1.
// Deterministic, independent of the order of the input lists, and monotone in each list's rank.
export const RRF_K = 60;
export const ENTITY_BONUS = 0.03;

export function fuseRankings(lists: readonly (readonly string[])[], bonus: ReadonlyMap<string, number> = new Map(), k = RRF_K): { id: string; score: number }[] {
  const parts = new Map<string, number[]>();
  for (const list of lists) {
    const seen = new Set<string>();
    list.forEach((id, index) => {
      if (seen.has(id)) return;
      seen.add(id);
      parts.set(id, [...(parts.get(id) ?? []), 1 / (k + index + 1)]);
    });
  }
  // Summing in a fixed order makes the score exactly independent of the order of the lists.
  const scores = [...parts.entries()].map(([id, values]) => ({ id, score: values.sort((a, b) => a - b).reduce((s, v) => s + v, 0) + (bonus.get(id) ?? 0) }));
  return scores.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}
