// Non-AI suggestions (design.md §10.4, Req 20.3): whole-word matches of the person's existing people
// and places (names and aliases), plus four-digit years. Labeled "Found by matching names and years
// (not AI)" in the UI.
import { containsWholeWords } from './normalize.ts';

export interface NamedProfile {
  id: string;
  name: string;
  aliases: readonly string[];
}

export interface HeuristicMatch {
  id: string;
  name: string;
  matched: string;
}

export interface HeuristicSuggestions {
  people: HeuristicMatch[];
  places: HeuristicMatch[];
  years: { year: number; evidence: string }[];
}

function matchProfiles(text: string, profiles: readonly NamedProfile[]): HeuristicMatch[] {
  const out: HeuristicMatch[] = [];
  for (const p of profiles) {
    const candidates = [p.name, ...p.aliases].filter((s) => s.trim().length > 0).sort((a, b) => b.length - a.length);
    const hit = candidates.find((c) => containsWholeWords(text, c));
    if (hit) out.push({ id: p.id, name: p.name, matched: hit });
  }
  return out;
}

export function heuristicSuggestions(
  text: string,
  people: readonly NamedProfile[],
  places: readonly NamedProfile[],
  currentYear: number,
): HeuristicSuggestions {
  const years = new Map<number, string>();
  for (const m of text.matchAll(/\b(1[0-9]{3}|20[0-9]{2})\b/g)) {
    const year = Number(m[1]);
    if (year > currentYear || years.has(year)) continue;
    const from = Math.max(0, m.index - 40);
    const to = Math.min(text.length, m.index + 44);
    years.set(year, text.slice(from, to).replace(/\s+/g, ' ').trim());
  }
  return {
    people: matchProfiles(text, people),
    places: matchProfiles(text, places),
    years: [...years.entries()].map(([year, evidence]) => ({ year, evidence })),
  };
}
