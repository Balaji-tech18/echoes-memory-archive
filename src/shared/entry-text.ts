// The text that represents a memory in a storybook and its PDF (Req 38.1): the approved story, else
// what the person wrote, else the latest transcript, else a caption. Shared so the preview in the
// browser shows exactly what the PDF prints.
import type { MemoryDetailDto } from './api-types.ts';
import type { Provenance } from './vocab.ts';

export function entryText(memory: Pick<MemoryDetailDto, 'currentStory' | 'body' | 'isSample' | 'transcripts' | 'media'>): { text: string; provenance: Provenance } {
  if (memory.currentStory) return { text: memory.currentStory.content, provenance: memory.currentStory.provenance };
  if (memory.body.trim()) return { text: memory.body, provenance: memory.isSample ? 'sample' : 'written_by_you' };
  const transcript = memory.transcripts[0];
  if (transcript) return { text: transcript.text, provenance: transcript.provenance };
  const caption = memory.media.find((m) => m.caption.trim());
  return { text: caption?.caption ?? '', provenance: memory.isSample ? 'sample' : 'written_by_you' };
}
