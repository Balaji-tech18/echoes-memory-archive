// Generates the tiny media fixtures in tests/fixtures/media/ (testing-guidelines.md: real files,
// plus disguised and malicious ones). Run with `node scripts/make-fixtures.ts`; the output is
// committed, so tests don't depend on this script.
import { mkdirSync, writeFileSync } from 'node:fs';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';

const dir = 'tests/fixtures/media';
mkdirSync(dir, { recursive: true });

const gradient = Buffer.alloc(64 * 48 * 3);
for (let y = 0; y < 48; y++) for (let x = 0; x < 64; x++) gradient.set([x * 4, y * 5, 120], (y * 64 + x) * 3);
const raw = { raw: { width: 64, height: 48, channels: 3 as const } };

// A JPEG with a capture date and GPS coordinates, to prove renditions drop both.
await sharp(gradient, raw)
  .withExif({
    IFD0: { Make: 'Echoes Test', Model: 'Fixture' },
    IFD2: { DateTimeOriginal: '1994:03:12 10:30:00' },
    IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '13/1 3/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '80/1 16/1 0/1' },
  })
  .jpeg({ quality: 80 })
  .toFile(`${dir}/photo-with-gps.jpg`);
await sharp(gradient, raw).png().toFile(`${dir}/photo.png`);
await sharp(gradient, raw).webp().toFile(`${dir}/photo.webp`);
await sharp(gradient, raw).tiff().toFile(`${dir}/photo.tiff`);
await sharp(gradient, raw).gif().toFile(`${dir}/photo.gif`);

// 0.3 s of a 440 Hz tone, 8 kHz mono 16-bit PCM.
const samples = 2400;
const wav = Buffer.alloc(44 + samples * 2);
wav.write('RIFF', 0, 'latin1');
wav.writeUInt32LE(36 + samples * 2, 4);
wav.write('WAVEfmt ', 8, 'latin1');
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(8000, 24);
wav.writeUInt32LE(16000, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36, 'latin1');
wav.writeUInt32LE(samples * 2, 40);
for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / 8000) * 8000), 44 + i * 2);
writeFileSync(`${dir}/voice.wav`, wav);

// Ten silent MPEG-1 Layer III frames (128 kbit/s, 44.1 kHz): a valid, playable MP3.
const frame = Buffer.alloc(417);
frame.set([0xff, 0xfb, 0x90, 0x64]);
writeFileSync(`${dir}/voice.mp3`, Buffer.concat(Array.from({ length: 10 }, () => frame)));

// The start of a WebM file (EBML header with DocType "webm"), as a browser recording begins.
writeFileSync(
  `${dir}/voice.webm`,
  Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01, 0x42, 0xf2, 0x81, 0x04, 0x42, 0xf3, 0x81, 0x08, 0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d, 0x42, 0x87, 0x81, 0x04, 0x42, 0x85, 0x81, 0x02, ...Array.from({ length: 64 }, () => 0)]),
);

// An MP4 container header (ftyp isom).
const ftyp = Buffer.alloc(32 + 64);
ftyp.writeUInt32BE(32, 0);
ftyp.write('ftypisom', 4, 'latin1');
ftyp.writeUInt32BE(0x200, 12);
ftyp.write('isomiso2avc1mp41', 16, 'latin1');
writeFileSync(`${dir}/clip.mp4`, ftyp);

const pdf = new PDFDocument({ size: 'A6' });
const chunks: Buffer[] = [];
pdf.on('data', (c: Buffer) => chunks.push(c));
const ended = new Promise((resolve) => pdf.on('end', resolve));
pdf.text('Fixture letter for Echoes tests.');
pdf.end();
await ended;
writeFileSync(`${dir}/letter.pdf`, Buffer.concat(chunks));

// Disguised and dangerous files: these must all be rejected by content, whatever their names.
writeFileSync(`${dir}/disguised-html.jpg`, '<!doctype html><html><body><script>alert("x")</script></body></html>\n'.repeat(4));
writeFileSync(`${dir}/drawing.svg`, '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script><rect width="10" height="10"/></svg>\n'.repeat(3));
const heic = Buffer.alloc(64);
heic.writeUInt32BE(24, 0);
heic.write('ftypheic', 4, 'latin1');
heic.write('mif1heic', 16, 'latin1');
writeFileSync(`${dir}/photo.heic`, heic);
const exe = Buffer.alloc(128);
exe.write('MZ', 0, 'latin1');
exe.writeUInt32LE(64, 60);
exe.write('PE\0\0', 64, 'latin1');
writeFileSync(`${dir}/program.jpg`, exe);
const jpeg = await sharp(gradient, raw).jpeg().toBuffer();
writeFileSync(`${dir}/truncated.jpg`, jpeg.subarray(0, 120));

console.log(`fixtures written to ${dir}`);
