// Makes the sample media in scripts/demo-assets/ (Req 48.2). Everything here is made for the demo:
// - illustrations drawn as SVG in this file and rendered to JPEG with sharp;
// - a PDF built with pdfkit;
// - recordings spoken by Windows' built-in speech synthesizer (System.Speech), so this step needs
//   Windows; the committed WAV files work everywhere;
// - a short silent animation of lamps, drawn on a canvas and recorded as WebM in headless Chromium.
// Run: node scripts/make-demo-assets.ts   (sources are listed in scripts/demo-assets/SOURCES.md)
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { SAMPLE_MEMORIES } from '../src/server/services/demo-content.ts';
import { PDF_FONTS } from '../src/server/pdf/storybook-pdf.ts';

const dir = 'scripts/demo-assets';
mkdirSync(dir, { recursive: true });

async function jpeg(name: string, svg: string): Promise<void> {
  await sharp(Buffer.from(svg)).jpeg({ quality: 84, mozjpeg: true }).toFile(`${dir}/${name}`);
}

// Class photo: three rows of children and a teacher, sepia, on a white photo print.
const kids = (row: number, count: number, y: number, scale: number) =>
  Array.from({ length: count }, (_, i) => {
    const x = 90 + i * ((620 - 60) / count) + row * 12;
    const tone = ['#5b4632', '#6a5139', '#4e3b2a'][(i + row) % 3];
    return `<g transform="translate(${x} ${y}) scale(${scale})"><rect x="-22" y="20" width="44" height="70" rx="16" fill="#e9dcc4"/><rect x="-22" y="52" width="44" height="40" rx="6" fill="#7c6a52"/><circle r="20" fill="${tone}"/><path d="M-20 -4 Q0 -30 20 -4" fill="#2b2118"/></g>`;
  }).join('');
await jpeg(
  'class-photo.jpg',
  `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600">
  <defs><filter id="grain"><feTurbulence baseFrequency="0.9" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 0.45 0 0 0 0 0.36 0 0 0 0 0.25 0 0 0 0.12 0"/><feComposite in2="SourceGraphic" operator="in"/></filter></defs>
  <rect width="800" height="600" fill="#f7f1e3"/>
  <rect x="40" y="40" width="720" height="470" fill="#cdb894"/>
  <rect x="40" y="40" width="720" height="200" fill="#bca47c"/>
  <rect x="40" y="380" width="720" height="130" fill="#a88f68"/>
  ${kids(0, 9, 130, 1)}${kids(1, 10, 230, 1.05)}${kids(2, 11, 330, 1.1)}
  <g transform="translate(700 120) scale(1.35)"><rect x="-22" y="20" width="44" height="95" rx="14" fill="#3d3326"/><circle r="19" fill="#5b4632"/><rect x="-14" y="-8" width="28" height="6" fill="#2b2118"/></g>
  <rect x="40" y="40" width="720" height="470" filter="url(#grain)"/>
  <text x="400" y="560" text-anchor="middle" font-family="Georgia, serif" font-size="26" fill="#4a4038">St. Mary’s School · Standard VI · 1970</text>
</svg>`,
);

// Kolam: rice-flour loops around a grid of dots on a dark doorstep.
const dots: string[] = [];
const loops: string[] = [];
for (let r = 0; r < 7; r++)
  for (let c = 0; c < 7; c++) {
    const x = 160 + c * 80;
    const y = 60 + r * 80;
    dots.push(`<circle cx="${x}" cy="${y}" r="5" fill="#fffaf0"/>`);
    if ((r + c) % 2 === 0) {
      // Four petals around every other dot, joined into a lattice like a pulli kolam.
      loops.push(
        `<path d="M${x - 40} ${y} Q${x} ${y - 46} ${x + 40} ${y} Q${x} ${y + 46} ${x - 40} ${y}" fill="none" stroke="#fffaf0" stroke-width="5" stroke-linecap="round"/>`,
        `<path d="M${x} ${y - 40} Q${x + 46} ${y} ${x} ${y + 40} Q${x - 46} ${y} ${x} ${y - 40}" fill="none" stroke="#fffaf0" stroke-width="5" stroke-linecap="round"/>`,
      );
    }
  }
await jpeg(
  'kolam.jpg',
  `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#3b2a22"/><rect width="800" height="600" fill="#5a3d2e" opacity="0.5"/>${loops.join('')}${dots.join('')}
  <circle cx="400" cy="300" r="70" fill="none" stroke="#f2b84b" stroke-width="8"/><path d="M370 300 q30 -60 60 0 q-30 40 -60 0" fill="#d9a441"/></svg>`,
);

// Bicycle against a pale wall.
await jpeg(
  'bicycle.jpg',
  `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#efe1b0"/><rect y="470" width="800" height="130" fill="#b9a07a"/>
  <g fill="none" stroke="#1f1a16" stroke-width="10" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="250" cy="390" r="105"/><circle cx="560" cy="390" r="105"/>
    <path d="M250 390 L360 250 L520 250 L560 390 M360 250 L420 390 L520 250 M420 390 L250 390 M500 210 L540 210 M520 250 L510 205 M360 250 L345 215 M325 215 L375 215"/>
  </g><circle cx="420" cy="390" r="16" fill="#1f1a16"/><path d="M0 470 L800 470" stroke="#8a7458" stroke-width="4"/></svg>`,
);

// A handwritten letter on lined, yellowed paper.
const letter = SAMPLE_MEMORIES.find((m) => m.key === 'sarah-letter')?.body ?? '';
function wrap(paragraph: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of paragraph.split(' ')) {
    if (line && `${line} ${word}`.length > width) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  return [...out, line];
}
const lines = letter.split('\n').flatMap((l) => (l.trim() === '' ? [''] : wrap(l, 44)));
await jpeg(
  'sarah-letter.jpg',
  `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="#f3e6c4"/>
  ${Array.from({ length: 24 }, (_, i) => `<line x1="60" x2="740" y1="${130 + i * 36}" y2="${130 + i * 36}" stroke="#b9c6d6" stroke-width="1.5"/>`).join('')}
  <line x1="110" x2="110" y1="40" y2="980" stroke="#d99a9a" stroke-width="2"/>
  ${lines.map((l, i) => `<text x="125" y="${124 + i * 36}" font-family="Ink Free, Segoe Script, Lucida Handwriting, cursive" font-size="27" fill="#2c3e66">${l.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`).join('')}
  <text x="700" y="80" text-anchor="end" font-family="Ink Free, Segoe Script, cursive" font-size="24" fill="#2c3e66">June 1980</text></svg>`,
);

// The appointment letter as a PDF document.
await new Promise<void>((done) => {
  const doc = new PDFDocument({ size: 'A5', margin: 50 });
  doc.registerFont('serif', PDF_FONTS.serif);
  doc.registerFont('display', PDF_FONTS.display);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  doc.on('end', () => {
    writeFileSync(`${dir}/appointment-letter.pdf`, Buffer.concat(chunks));
    done();
  });
  doc.font('display').fontSize(16).text('Southern Textiles Ltd.', { align: 'center' });
  doc.font('serif').fontSize(10).text('Sample document made for the Echoes demo — not a real company.', { align: 'center' }).moveDown(2);
  doc.fontSize(11).text('14 July 1980').moveDown();
  doc.text('Dear Miss Meera Raman,').moveDown();
  doc.text('We are pleased to offer you the post of Junior Accountant at our Bangalore office, with effect from 4 August 1980. Kindly report to Mr. K. Rao at 9 a.m. with this letter.').moveDown();
  doc.text('Yours faithfully,').moveDown(2);
  doc.text('Personnel Department');
  doc.end();
});

// Recordings with Windows speech synthesis (synthetic voice, made for the demo).
function speak(file: string, text: string, rate: number): void {
  const out = resolve(dir, file).replace(/'/g, "''");
  const script = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Rate = ${rate}; $f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono); $s.SetOutputToWaveFile('${out}', $f); $s.Speak([Console]::In.ReadToEnd()); $s.Dispose()`;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { input: text });
}
const kites = SAMPLE_MEMORIES.find((m) => m.key === 'kites')?.transcript ?? '';
const machine = SAMPLE_MEMORIES.find((m) => m.key === 'answering-machine')?.transcript ?? '';
if (process.platform === 'win32') {
  speak('kites-voice.wav', kites, -1);
  speak('amma-answering-machine.wav', machine, 0);
} else {
  console.warn('Skipping the recordings: they are made with Windows speech synthesis.');
}

// A silent animation of lamps, recorded from a canvas in headless Chromium.
try {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  // Runs inside the browser page, so it is passed as source text: this script is type-checked
  // against Node's types, which have no DOM.
  const lampsScript = `(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no canvas');
    const stream = canvas.captureStream(24);
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 600000 });
    const parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    const stopped = new Promise((r) => (rec.onstop = r));
    rec.start();
    const started = performance.now();
    await new Promise((done) => {
      const frame = () => {
        const t = (performance.now() - started) / 1000;
        g.fillStyle = '#12100e';
        g.fillRect(0, 0, 640, 360);
        g.fillStyle = '#2a2018';
        g.fillRect(0, 250, 640, 110);
        for (let i = 0; i < 7; i++) {
          const x = 70 + i * 85;
          g.fillStyle = '#8a5a14';
          g.beginPath();
          g.ellipse(x, 262, 26, 10, 0, 0, Math.PI);
          g.fill();
          const flicker = 1 + 0.15 * Math.sin(t * 9 + i * 1.7) + 0.08 * Math.sin(t * 23 + i);
          const grad = g.createRadialGradient(x, 235, 2, x, 235, 60 * flicker);
          grad.addColorStop(0, 'rgba(255,214,120,0.55)');
          grad.addColorStop(1, 'rgba(255,214,120,0)');
          g.fillStyle = grad;
          g.fillRect(x - 70, 160, 140, 120);
          g.fillStyle = '#ffd27a';
          g.beginPath();
          g.ellipse(x + Math.sin(t * 5 + i) * 2, 238, 6, 18 * flicker, 0, 0, Math.PI * 2);
          g.fill();
        }
        if (t < 5) requestAnimationFrame(frame);
        else done();
      };
      frame();
    });
    rec.stop();
    await stopped;
    const blob = new Blob(parts, { type: 'video/webm' });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  })()`;
  const base64 = await page.evaluate<string>(lampsScript);
  writeFileSync(`${dir}/diwali-lamps.webm`, Buffer.from(base64, 'base64'));
  await browser.close();
} catch (error) {
  console.warn(`Skipping the animation (needs Playwright's Chromium): ${(error as Error).message}`);
}

console.log(`demo assets written to ${dir}`);
