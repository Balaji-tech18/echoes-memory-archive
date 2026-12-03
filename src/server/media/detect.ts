// Content-based type detection and the upload allowlist (design.md §7.1, Req 7.2–7.4). The file's
// own bytes decide its type; the name and the browser's declared type are never trusted.
import { fileTypeFromBuffer } from 'file-type';
import { MEDIA_LIMITS, type MediaType } from '#shared/limits.ts';

/** Detected MIME types accepted for each media type, mapped to the type the file is stored as. */
const ACCEPTED: Record<MediaType, Record<string, string>> = {
  image: {
    'image/jpeg': 'image/jpeg',
    'image/png': 'image/png',
    'image/webp': 'image/webp',
    'image/gif': 'image/gif',
    'image/tiff': 'image/tiff',
    'image/avif': 'image/avif',
  },
  audio: {
    'audio/webm': 'audio/webm',
    // Browsers record audio-only WebM; its container looks like video.
    'video/webm': 'audio/webm',
    'audio/ogg': 'audio/ogg',
    'audio/opus': 'audio/ogg',
    'audio/mpeg': 'audio/mpeg',
    'audio/mp4': 'audio/mp4',
    'audio/x-m4a': 'audio/mp4',
    'video/mp4': 'audio/mp4',
    'audio/aac': 'audio/aac',
    'audio/wav': 'audio/wav',
    'audio/x-wav': 'audio/wav',
    'audio/vnd.wave': 'audio/wav',
    'audio/flac': 'audio/flac',
    'audio/x-flac': 'audio/flac',
  },
  video: {
    'video/mp4': 'video/mp4',
    'video/x-m4v': 'video/mp4',
    'video/webm': 'video/webm',
    'video/quicktime': 'video/quicktime',
  },
  document: { 'application/pdf': 'application/pdf' },
};

export type DetectionResult =
  | { ok: true; mimeType: string }
  | { ok: false; code: 'unsupported_type' | 'heic' | 'unreadable'; message: string };

export const UPLOAD_MESSAGES = {
  heic: 'This photo is in HEIC format, which Echoes can’t keep yet. On an iPhone, choose “Most Compatible” in Camera settings, or export the photo as JPEG, then upload it again.',
  unsupported: (mediaType: MediaType) =>
    ({
      image: 'This file isn’t a photo Echoes can keep. Use JPEG, PNG, WebP, GIF, TIFF or AVIF.',
      audio: 'This file isn’t a recording Echoes can keep. Use WebM, Ogg, MP3, M4A/AAC, WAV or FLAC.',
      video: 'This file isn’t a video Echoes can keep. Use MP4, WebM or QuickTime.',
      document: 'This file isn’t a PDF. Scan letters and papers as PDF, JPEG or PNG.',
    })[mediaType],
  unreadable: 'This file seems to be damaged or incomplete, so it couldn’t be read. Try saving or exporting it again.',
  tooLarge: (mediaType: MediaType) => `This file is larger than ${Math.round(MEDIA_LIMITS[mediaType].maxBytes / (1024 * 1024))} MB, the most Echoes keeps for this kind of file.`,
};

export async function detectUpload(head: Uint8Array, mediaType: MediaType): Promise<DetectionResult> {
  if (head.byteLength < 12) return { ok: false, code: 'unreadable', message: UPLOAD_MESSAGES.unreadable };
  const detected = await fileTypeFromBuffer(head);
  if (!detected) return { ok: false, code: 'unsupported_type', message: UPLOAD_MESSAGES.unsupported(mediaType) };
  if (detected.mime === 'image/heic' || detected.mime === 'image/heif' || detected.mime.startsWith('image/heic')) {
    return { ok: false, code: 'heic', message: UPLOAD_MESSAGES.heic };
  }
  const stored = ACCEPTED[mediaType][detected.mime];
  if (!stored) return { ok: false, code: 'unsupported_type', message: UPLOAD_MESSAGES.unsupported(mediaType) };
  return { ok: true, mimeType: stored };
}

/** Which media type a browser-declared MIME type suggests, to route a dropped file. */
export function mediaTypeForDeclared(declared: string): MediaType | null {
  if (declared.startsWith('image/')) return 'image';
  if (declared.startsWith('audio/')) return 'audio';
  if (declared.startsWith('video/')) return 'video';
  if (declared === 'application/pdf') return 'document';
  return null;
}

/** A safe display name: no directories, control or reserved characters, at most 255 characters. */
export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const clean = base
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex -- removing control characters is the point
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return (clean === '' || clean === '.' || clean === '..' ? 'file' : clean).slice(0, 255);
}
