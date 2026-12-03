// Splits memory text into overlapping windows for embedding (design.md §11.1): about 120 words with
// 30 words of overlap, each labeled with the field it came from.
import type { ChunkSource } from '../db/schema.ts';

export interface Chunk {
  source: ChunkSource;
  content: string;
}

export function chunkText(text: string, source: ChunkSource, size = 120, overlap = 30): Chunk[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length === 0) return [];
  const out: Chunk[] = [];
  const step = Math.max(1, size - overlap);
  for (let start = 0; start < words.length; start += step) {
    const content = words.slice(start, start + size).join(' ').slice(0, 2_000);
    out.push({ source, content });
    if (start + size >= words.length) break;
  }
  return out;
}
