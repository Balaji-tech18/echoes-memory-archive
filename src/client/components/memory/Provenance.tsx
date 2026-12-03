// Provenance labels (Req 5.5, 31.4): text plus an icon, never color alone (design-system.md).
import { BadgeCheck, FileText, FlaskConical, Lightbulb, Mic, PenLine, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { PROVENANCE_LABELS, type Provenance } from '#shared/vocab.ts';
import { Badge } from '../ui/Feedback.tsx';

const ICONS: Record<Provenance, ReactNode> = {
  written_by_you: <PenLine />,
  original_recording: <Mic />,
  machine_transcript: <FileText />,
  edited_transcript: <FileText />,
  typed_transcript: <FileText />,
  ai_draft: <Sparkles />,
  ai_assisted: <BadgeCheck />,
  ai_assisted_edited: <BadgeCheck />,
  sample: <FlaskConical />,
};

const TONES: Record<Provenance, 'neutral' | 'info' | 'success' | 'gold' | 'warning'> = {
  written_by_you: 'neutral',
  original_recording: 'neutral',
  machine_transcript: 'neutral',
  edited_transcript: 'neutral',
  typed_transcript: 'neutral',
  ai_draft: 'info',
  ai_assisted: 'success',
  ai_assisted_edited: 'success',
  sample: 'warning',
};

const SHORT: Record<Provenance, string> = {
  written_by_you: 'Written by you',
  original_recording: 'Original recording',
  machine_transcript: 'Machine transcript',
  edited_transcript: 'Edited transcript',
  typed_transcript: 'Typed transcript',
  ai_draft: 'AI draft to review',
  ai_assisted: 'AI-assisted, approved',
  ai_assisted_edited: 'AI-assisted, edited',
  sample: 'Sample content',
};

export function ProvenanceBadge({ provenance, long = false, suffix }: { provenance: Provenance; long?: boolean; suffix?: string }) {
  return (
    <Badge tone={TONES[provenance]} icon={ICONS[provenance]}>
      {long ? PROVENANCE_LABELS[provenance] : SHORT[provenance]}
      {suffix ? ` ${suffix}` : ''}
    </Badge>
  );
}

export function InferenceTag() {
  return (
    <Badge tone="info" icon={<Lightbulb />} className="ml-1 align-middle">
      Inference
    </Badge>
  );
}
