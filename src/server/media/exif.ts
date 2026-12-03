// Reads the capture date from an image's EXIF block (as returned by sharp's metadata().exif). Only
// the date is read; it becomes a suggestion the person must accept (Req 7.9). GPS and every other
// tag are ignored, and renditions are written without any metadata (Req 7.7, 34.3).

const EXIF_HEADER = Buffer.from('Exif\0\0', 'latin1');

function readDateTag(tiff: Buffer, little: boolean, ifdOffset: number, wanted: readonly number[]): { tag: number; value: string } | null {
  const u16 = (o: number) => (little ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o));
  const u32 = (o: number) => (little ? tiff.readUInt32LE(o) : tiff.readUInt32BE(o));
  if (ifdOffset + 2 > tiff.length) return null;
  const count = u16(ifdOffset);
  let found: { tag: number; value: string } | null = null;
  for (let i = 0; i < count; i++) {
    const entry = ifdOffset + 2 + i * 12;
    if (entry + 12 > tiff.length) break;
    const tag = u16(entry);
    if (!wanted.includes(tag)) continue;
    const type = u16(entry + 2);
    const n = u32(entry + 4);
    if (type !== 2 || n < 19) continue;
    const offset = u32(entry + 8);
    if (offset + 19 > tiff.length) continue;
    const value = tiff.toString('latin1', offset, offset + 19);
    if (!found || wanted.indexOf(tag) < wanted.indexOf(found.tag)) found = { tag, value };
  }
  return found;
}

function findPointer(tiff: Buffer, little: boolean, ifdOffset: number, pointerTag: number): number | null {
  const u16 = (o: number) => (little ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o));
  const u32 = (o: number) => (little ? tiff.readUInt32LE(o) : tiff.readUInt32BE(o));
  if (ifdOffset + 2 > tiff.length) return null;
  const count = u16(ifdOffset);
  for (let i = 0; i < count; i++) {
    const entry = ifdOffset + 2 + i * 12;
    if (entry + 12 > tiff.length) break;
    if (u16(entry) === pointerTag) return u32(entry + 8);
  }
  return null;
}

/** Returns `YYYY-MM-DD` from DateTimeOriginal (or DateTimeDigitized, or DateTime), or null. */
export function exifCaptureDate(exif: Buffer | undefined, today: string): string | null {
  if (!exif || exif.length < 14) return null;
  try {
    const tiff = exif.subarray(0, 6).equals(EXIF_HEADER) ? exif.subarray(6) : exif;
    const order = tiff.toString('latin1', 0, 2);
    if (order !== 'II' && order !== 'MM') return null;
    const little = order === 'II';
    const ifd0 = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
    const exifIfd = findPointer(tiff, little, ifd0, 0x8769);
    const hit = (exifIfd !== null ? readDateTag(tiff, little, exifIfd, [0x9003, 0x9004]) : null) ?? readDateTag(tiff, little, ifd0, [0x0132]);
    if (!hit) return null;
    const m = /^(\d{4}):(\d{2}):(\d{2})/.exec(hit.value);
    if (!m) return null;
    const iso = `${m[1]}-${m[2]}-${m[3]}`;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (year < 1000 || month < 1 || month > 12 || day < 1 || day > 31 || iso > today) return null;
    return iso;
  } catch {
    return null;
  }
}
