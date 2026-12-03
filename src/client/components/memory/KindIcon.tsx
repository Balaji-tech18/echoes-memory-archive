import { CalendarHeart, Camera, FileText, Film, Mail, Mic, PenLine } from 'lucide-react';
import type { MemoryKind } from '#shared/vocab.ts';

export function KindIcon({ kind, className = 'size-5' }: { kind: MemoryKind; className?: string }) {
  const props = { className, 'aria-hidden': true as const };
  switch (kind) {
    case 'written':
      return <PenLine {...props} />;
    case 'voice':
      return <Mic {...props} />;
    case 'photo':
      return <Camera {...props} />;
    case 'video':
      return <Film {...props} />;
    case 'letter':
      return <Mail {...props} />;
    case 'document':
      return <FileText {...props} />;
    case 'event':
      return <CalendarHeart {...props} />;
  }
}
