// Storybook PDF (design.md §14, Req 38): cover, dedication, contents, entries, closing page. Fonts
// are embedded (static OFL fonts from Fontsource), photos come from display renditions converted to
// JPEG without metadata, and every AI-assisted text carries a provenance note.
import type { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';

const font = (pkg: string, file: string) => fileURLToPath(new URL(`../../../node_modules/${pkg}/files/${file}`, import.meta.url));
export const PDF_FONTS = {
  display: font('@fontsource/fraunces', 'fraunces-latin-600-normal.woff'),
  serif: font('@fontsource/fraunces', 'fraunces-latin-400-normal.woff'),
  serifItalic: font('@fontsource/fraunces', 'fraunces-latin-400-italic.woff'),
  sans: font('@fontsource/atkinson-hyperlegible-next', 'atkinson-hyperlegible-next-latin-400-normal.woff'),
  sansBold: font('@fontsource/atkinson-hyperlegible-next', 'atkinson-hyperlegible-next-latin-700-normal.woff'),
  mono: font('@fontsource/ibm-plex-mono', 'ibm-plex-mono-latin-400-normal.woff'),
};

const INK = '#1F1A16';
const INK_SOFT = '#4A4038';
const AMBER = '#8A5A14';
const PARCHMENT = '#F5EEE1';

export interface PrintPhoto {
  assetId: string;
  altText: string;
  caption: string;
}

export interface PrintEntry {
  title: string;
  dateLabel: string;
  text: string;
  /** Plain-language provenance of `text`, e.g. "Written by you" or "AI-assisted, approved by you". */
  textProvenance: string;
  textIsAiAssisted: boolean;
  bridgeText: string;
  bridgeIsAi: boolean;
  quote: string | null;
  photos: PrintPhoto[];
  isSample: boolean;
}

export interface PrintModel {
  title: string;
  subtitle: string;
  dedication: string;
  introduction: string;
  introductionIsAi: boolean;
  closing: string;
  coverAssetId: string | null;
  entries: PrintEntry[];
  exportedOn: string;
}

export type ImageLoader = (assetId: string) => Promise<Buffer | null>;

/** Converts a display rendition to a JPEG that pdfkit can embed; sharp drops all metadata. */
export async function toPrintJpeg(input: Buffer): Promise<Buffer> {
  return sharp(input).rotate().resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80, mozjpeg: true }).toBuffer();
}

export async function renderStorybookPdf(model: PrintModel, loadImage: ImageLoader, out: Writable): Promise<void> {
  const doc = new PDFDocument({ size: 'A5', margins: { top: 54, bottom: 60, left: 50, right: 50 }, bufferPages: true, info: { Title: model.title, Creator: 'Echoes — A Living Memory Archive' } });
  doc.registerFont('display', PDF_FONTS.display);
  doc.registerFont('serif', PDF_FONTS.serif);
  doc.registerFont('serifItalic', PDF_FONTS.serifItalic);
  doc.registerFont('sans', PDF_FONTS.sans);
  doc.registerFont('sansBold', PDF_FONTS.sansBold);
  doc.registerFont('mono', PDF_FONTS.mono);
  const done = new Promise<void>((resolve, reject) => {
    out.on('finish', resolve);
    out.on('error', reject);
    doc.on('error', reject);
  });
  // A cancelled download rejects `done` while pages are still being drawn (for example while a
  // photo is prepared). Mark it handled now, so Node doesn't treat it as an unhandled rejection
  // and exit; the error is still raised by the `await done` at the end.
  done.catch(() => undefined);
  const cancelled = () => out.destroyed;
  doc.pipe(out);
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const images = new Map<string, Buffer | null>();
  const image = async (assetId: string) => {
    if (!images.has(assetId)) {
      const raw = await loadImage(assetId).catch(() => null);
      images.set(assetId, raw ? await toPrintJpeg(raw).catch(() => null) : null);
    }
    return images.get(assetId) ?? null;
  };

  // Cover
  doc.rect(0, 0, doc.page.width, doc.page.height).fill('#12100E');
  const cover = model.coverAssetId ? await image(model.coverAssetId) : null;
  if (cover) {
    doc.rect(70, 90, doc.page.width - 140, 230).fill(PARCHMENT);
    doc.image(cover, 80, 100, { fit: [doc.page.width - 160, 210], align: 'center', valign: 'center' });
  }
  doc.fillColor('#E8C77A').font('mono').fontSize(9).text('ECHOES · A LIVING MEMORY ARCHIVE', 50, cover ? 350 : 200, { width, align: 'center', characterSpacing: 1.5 });
  doc.fillColor('#F5EEE1').font('display').fontSize(30).text(model.title, 50, doc.y + 18, { width, align: 'center' });
  if (model.subtitle) doc.fillColor('#C9BBA8').font('serifItalic').fontSize(14).text(model.subtitle, { width, align: 'center' });

  // Dedication
  if (model.dedication.trim()) {
    doc.addPage();
    doc.fillColor(INK).font('serifItalic').fontSize(15).text(model.dedication, 50, doc.page.height / 3, { width, align: 'center', lineGap: 4 });
  }

  // Contents: reserve pages now, fill them once entry page numbers are known.
  const perPage = 20;
  const tocPages = Math.max(1, Math.ceil(model.entries.length / perPage));
  const tocStart = doc.bufferedPageRange().count;
  for (let i = 0; i < tocPages; i++) doc.addPage();

  // Introduction
  if (model.introduction.trim()) {
    doc.addPage();
    doc.fillColor(AMBER).font('mono').fontSize(9).text('INTRODUCTION', { characterSpacing: 1.5 });
    doc.moveDown(0.6);
    doc.fillColor(INK).font('serif').fontSize(12).text(model.introduction, { width, lineGap: 3, paragraphGap: 6 });
    if (model.introductionIsAi) note(doc, 'This introduction was drafted with AI from the memories in this book and reviewed by its author.');
  }

  const entryPages: number[] = [];
  for (const entry of model.entries) {
    // Nobody is reading any more: stop preparing photos and pages for a cancelled download.
    if (cancelled()) break;
    doc.addPage();
    entryPages.push(doc.bufferedPageRange().count);
    if (entry.bridgeText.trim()) {
      doc.fillColor(INK_SOFT).font('serifItalic').fontSize(11).text(entry.bridgeText, { width, lineGap: 2 });
      if (entry.bridgeIsAi) note(doc, 'Bridging text drafted with AI and reviewed by the author.');
      doc.moveDown(0.8);
    }
    doc.fillColor(AMBER).font('mono').fontSize(9).text(entry.dateLabel.toUpperCase(), { characterSpacing: 1.2 });
    doc.fillColor(INK).font('display').fontSize(20).text(entry.title, { width });
    doc.moveDown(0.5);
    const photos = entry.photos.slice(0, 4);
    for (const photo of photos) {
      const jpeg = await image(photo.assetId);
      if (!jpeg) continue;
      const maxH = photos.length > 1 ? 170 : 240;
      if (doc.y + maxH > doc.page.height - doc.page.margins.bottom) doc.addPage();
      const top = doc.y;
      doc.image(jpeg, doc.page.margins.left, top, { fit: [width, maxH], align: 'center' });
      doc.y = top + maxH + 4;
      if (photo.caption.trim()) doc.fillColor(INK_SOFT).font('sans').fontSize(9).text(photo.caption, { width, align: 'center' });
      doc.moveDown(0.4);
    }
    if (entry.text.trim()) {
      doc.fillColor(INK).font('serif').fontSize(11.5).text(entry.text, { width, lineGap: 3, paragraphGap: 6 });
    }
    if (entry.quote) {
      doc.moveDown(0.6);
      const y = doc.y;
      doc.fillColor(AMBER).font('serifItalic').fontSize(13).text(`“${entry.quote}”`, doc.page.margins.left + 14, y, { width: width - 14, lineGap: 2 });
      doc
        .moveTo(doc.page.margins.left + 4, y)
        .lineTo(doc.page.margins.left + 4, doc.y)
        .lineWidth(2)
        .strokeColor('#D9A441')
        .stroke();
      doc.x = doc.page.margins.left;
    }
    doc.moveDown(0.8);
    const provenance = entry.isSample ? 'Sample content made for the Echoes demo.' : `Text: ${entry.textProvenance}.`;
    note(doc, entry.textIsAiAssisted ? `${provenance} This text was drafted with AI from the author’s own recording and approved by them.` : provenance);
  }

  // Closing page
  doc.addPage();
  if (model.closing.trim()) doc.fillColor(INK).font('serif').fontSize(12).text(model.closing, 50, doc.page.height / 4, { width, align: 'center', lineGap: 3 });
  doc.fillColor(INK_SOFT).font('mono').fontSize(9).text(`Preserved with Echoes · exported ${model.exportedOn}`, 50, doc.page.height - 120, { width, align: 'center' });

  // Fill in the contents now that page numbers are known.
  for (let p = 0; p < tocPages; p++) {
    doc.switchToPage(tocStart + p);
    doc.x = doc.page.margins.left;
    doc.y = doc.page.margins.top;
    doc.fillColor(AMBER).font('mono').fontSize(9).text(p === 0 ? 'CONTENTS' : 'CONTENTS (CONTINUED)', { characterSpacing: 1.5 });
    doc.moveDown(0.8);
    for (let i = p * perPage; i < Math.min(model.entries.length, (p + 1) * perPage); i++) {
      const e = model.entries[i];
      if (!e) continue;
      const y = doc.y;
      doc.fillColor(INK).font('serif').fontSize(11).text(e.title, doc.page.margins.left, y, { width: width - 40, lineBreak: false, ellipsis: true });
      doc.fillColor(INK_SOFT).font('mono').fontSize(9).text(String(entryPages[i] ?? ''), doc.page.margins.left + width - 36, y + 1, { width: 36, align: 'right' });
      doc.y = y + 20;
    }
  }
  // Page numbers on every page but the cover.
  const range = doc.bufferedPageRange();
  for (let i = 1; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    // Writing inside the bottom margin would make pdfkit start a new page; lift the margin briefly.
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.fillColor(INK_SOFT).font('mono').fontSize(8).text(String(i + 1), 0, doc.page.height - 36, { width: doc.page.width, align: 'center', lineBreak: false });
    doc.page.margins.bottom = bottom;
  }
  if (cancelled()) {
    doc.end();
    await done;
    return;
  }
  doc.flushPages();
  doc.end();
  await done;
}

function note(doc: PDFKit.PDFDocument, text: string): void {
  doc.moveDown(0.3);
  doc.fillColor('#6B5F55').font('sans').fontSize(8).text(text, { width: doc.page.width - doc.page.margins.left - doc.page.margins.right });
  doc.fillColor(INK);
}
