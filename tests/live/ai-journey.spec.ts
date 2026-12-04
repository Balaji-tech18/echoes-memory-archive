// Opt-in live journey through the AI features in a real browser (Req 8, 14–19, 23, 30–31, 36),
// using the providers configured in .env. Chromium's fake microphone plays a synthetic demo
// recording (scripts/demo-assets/kites-voice.wav), so the AI service receives that recording, its
// transcript, and excerpts of the fictional sample archive. Never part of `npm run test:e2e`.
//   npm run test:live:browser
// Screenshots and a timing report are written to .cache/live (git-ignored).
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { AnswerDto, CapabilitiesDto, ConversationMessageDto, JobDto, MemoryDetailDto, Paged, SearchResponseDto, StorybookDetailDto } from '../../src/shared/api-types.ts';
import { RECORDING_CONSENT_TEXT } from '../../src/shared/vocab.ts';
import { expectAccessible, watchErrors } from '../e2e/helpers.ts';

const OUT = '.cache/live';
const steps: { step: string; seconds: number; detail: string }[] = [];

const clip = (s: string, n = 300) => (s.length > n ? `${s.slice(0, n)}…` : s);

function note(step: string, started: number, detail: string): void {
  const seconds = Math.round((Date.now() - started) / 100) / 10;
  steps.push({ step, seconds, detail });
  console.log(`${step.padEnd(22)}${String(seconds).padStart(7)} s  ${detail}`);
}

function printAnswer(a: AnswerDto | null): void {
  for (const s of a?.sentences ?? []) console.log(`    ${s.basis === 'inferred' ? '[inference] ' : ''}${clip(s.text, 220)} ${s.citations.join(' ')}`);
  if (a?.notice) console.log(`    (${a.notice})`);
}

async function getJson<T>(page: Page, path: string): Promise<T> {
  const res = await page.request.get(path);
  expect(res.ok(), `GET ${path} → ${res.status()}`).toBe(true);
  return (await res.json()) as T;
}

/** The newest job of a kind once nothing of that kind is still queued or running. */
function settled(jobs: readonly JobDto[], kind: string): JobDto | null {
  const mine = jobs.filter((j) => j.kind === kind);
  if (mine.length === 0 || mine.some((j) => j.status === 'queued' || j.status === 'running')) return null;
  return [...mine].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
}

async function waitForJob(page: Page, load: () => Promise<{ jobs: JobDto[] }>, kind: string, timeoutMs: number): Promise<JobDto> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const job = settled((await load()).jobs, kind);
    if (job) return job;
    if (Date.now() > deadline) throw new Error(`the ${kind} job didn’t finish in ${timeoutMs / 1000} s`);
    await page.waitForTimeout(1_500);
  }
}

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
}

test('records, transcribes, drafts and approves a story, then asks the archive, with real AI', async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  const errors = watchErrors(page);
  const caps = await getJson<CapabilitiesDto>(page, '/api/capabilities');
  test.skip(!caps.transcription.available || !caps.generation.available, 'Set GROQ_API_KEY or OPENAI_API_KEY in .env to run the live journey.');
  console.log(`transcription: ${caps.transcription.label} · ${caps.transcription.model}; generation: ${caps.generation.label} · ${caps.generation.model}; embeddings: ${caps.embeddings.label ?? 'off'}`);

  await test.step('start a demo archive', async () => {
    const t = Date.now();
    await page.goto('/');
    await page.getByRole('button', { name: 'Explore a demo archive' }).click();
    await page.waitForURL(/\/home$/, { timeout: 120_000 });
    // As in tests/e2e/global-setup.ts: wait until the sample photos and recordings are processed.
    await expect
      .poll(
        async () => {
          const list = await getJson<Paged<{ cover: { status: string } | null }>>(page, '/api/memories?limit=30');
          return list.items.length > 0 && list.items.every((m) => !m.cover || m.cover.status === 'ready' || m.cover.status === 'failed');
        },
        { timeout: 180_000, intervals: [1_000] },
      )
      .toBe(true);
    note('demo archive', t, 'sample archive processed');
  });

  await test.step('turn on transcription and story drafts in Settings', async () => {
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'AI choices' })).toBeVisible();
    for (const name of ['Transcription', 'Story drafts and answers']) {
      // The switch shows the consent the server has stored, so it turns on once the save succeeds.
      await page.getByRole('switch', { name: `Off — ${name}` }).click({ force: true });
      await expect(page.getByRole('switch', { name: `On — ${name}` })).toBeChecked();
    }
    await expectAccessible(page, 'settings: AI on', { soft: true });
  });

  let memoryId = '';
  await test.step('record a memory with the fake microphone', async () => {
    const t = Date.now();
    await page.goto('/add?mode=record');
    await page.getByLabel('What is this recording about? (optional)').fill('Kites with Thatha (live check)');
    const start = page.getByRole('button', { name: 'Start recording' });
    await expect(start).toBeDisabled();
    await page.getByText(RECORDING_CONSENT_TEXT).click();
    await start.click();
    await expect(page.getByRole('timer')).toBeVisible();
    await page.waitForTimeout(6_000);
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByText('Paused', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Resume' }).click();
    await page.waitForTimeout(16_000);
    await page.getByRole('button', { name: 'Stop' }).click();
    await expect(page.getByRole('button', { name: 'Save this recording' })).toBeVisible();
    await expectAccessible(page, 'recorder: listen back', { soft: true });
    await shot(page, '01-recorder-review');
    await page.getByRole('button', { name: 'Save this recording' }).click();
    await page.waitForURL(/\/studio\/[0-9a-f-]{36}$/, { timeout: 120_000 });
    memoryId = new URL(page.url()).pathname.split('/').pop() ?? '';
    const audio = (await getJson<MemoryDetailDto>(page, `/api/memories/${memoryId}`)).media[0];
    note('record and save', t, `${audio?.mimeType ?? '?'} · ${Math.round((audio?.sizeBytes ?? 0) / 1024)} KB · ${((audio?.durationMs ?? 0) / 1000).toFixed(1)} s`);
  });

  const memory = () => getJson<MemoryDetailDto>(page, `/api/memories/${memoryId}`);
  let transcriptText = '';
  await test.step('wait for the machine transcript', async () => {
    const t = Date.now();
    const job = await waitForJob(page, memory, 'transcribe', 180_000);
    expect(job.status, job.errorMessage ?? '').toBe('succeeded');
    await expect(page.getByText('Machine transcript — may contain errors').first()).toBeVisible();
    const latest = (await memory()).transcripts[0];
    transcriptText = latest?.text ?? '';
    note('transcription', t, `${latest?.provider} · ${latest?.model} · ${latest?.language ?? '?'} · ${latest?.segments?.length ?? 0} segments`);
    console.log(`    “${clip(transcriptText)}”`);
    await expectAccessible(page, 'studio: machine transcript', { soft: true });
    await shot(page, '02-studio-transcript');
  });

  await test.step('correct a misheard name, if there is one', async () => {
    const fixed = transcriptText.replace(/\b(Thitha|Titha|Thata|Tatha|Tata|Thaatha)\b/g, 'Thatha');
    if (fixed === transcriptText) {
      console.log('    no correction needed');
      return;
    }
    await page.getByRole('button', { name: 'Correct the transcript' }).click();
    await page.getByLabel('Correct the transcript').fill(fixed);
    await page.getByRole('button', { name: 'Save the corrected transcript' }).click();
    await expect(page.getByText('Transcript edited by you').first()).toBeVisible();
    console.log('    corrected the name to “Thatha” (saved as version 2)');
  });

  await test.step('draft the story with AI', async () => {
    const t = Date.now();
    await page.getByRole('button', { name: 'Draft a story with AI' }).click();
    const job = await waitForJob(page, memory, 'draft_story', 240_000);
    expect(job.status, job.errorMessage ?? '').toBe('succeeded');
    await expect(page.getByRole('heading', { name: 'Review the AI draft' })).toBeVisible();
    const draft = (await memory()).pendingDraft;
    const x = draft?.extraction;
    const counts = x ? Object.entries(x).map(([k, v]) => `${k} ${(v as unknown[]).length}`).join(', ') : 'none';
    note('story draft', t, `${draft?.provider} · ${draft?.model} · flagged ${JSON.stringify(draft?.reviewFlags?.novel.map((n) => n.token) ?? [])} · ${counts}`);
    console.log(`    “${clip(draft?.content ?? '', 500)}”`);
    await expectAccessible(page, 'studio: AI draft review', { soft: true });
    await shot(page, '03-draft-review');
  });

  await test.step('approve the story', async () => {
    const t = Date.now();
    const check = page.getByText('I’ve checked the highlighted words');
    if (await check.isVisible()) await check.click();
    await page.getByRole('button', { name: 'Approve and save the story' }).click();
    await expect(page.getByText('AI-assisted, approved by you').first()).toBeVisible();
    const m = await memory();
    note('approve', t, `story ${m.currentStory?.provenance}; people: ${m.people.map((p) => p.name).join(', ') || 'none'}; places: ${m.places.map((p) => p.name).join(', ') || 'none'}; highlights ${m.highlights.length}`);
    await expectAccessible(page, 'studio: approved story', { soft: true });
    await shot(page, '04-approved-story');
  });

  await test.step('ask Echo Search', async () => {
    const t = Date.now();
    await page.goto('/search');
    await page.getByLabel('Your question or keywords').fill('When did I visit Chennai for the first time?');
    const response = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/search' && r.request().method() === 'POST', { timeout: 120_000 });
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    const body = (await (await response).json()) as SearchResponseDto;
    await expect(page.getByRole('heading', { name: /matching memor/ })).toBeVisible();
    const a = body.answer;
    note('search answer', t, `${a?.mode} · ${a?.provider ?? 'no provider'} · ${body.results.length} results · first: ${body.results[0]?.memory.title ?? 'none'}`);
    printAnswer(a);
    expect.soft(a?.mode, 'Echo Search answered with AI').toBe('ai');
    if (a?.mode === 'ai') await expect.soft(page.getByText(/^AI summary of \d+ memor/)).toBeVisible();
    await expectAccessible(page, 'search: AI answer', { soft: true });
    await shot(page, '05-search-answer');
  });

  await test.step('talk with the archive', async () => {
    const t = Date.now();
    await page.goto('/conversations');
    const reply = page.waitForResponse((r) => /^\/api\/conversations\/[^/]+\/messages$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST', { timeout: 120_000 });
    await page.getByRole('button', { name: 'What life lessons did I save?' }).click();
    const body = (await (await reply).json()) as { assistant: ConversationMessageDto };
    const a = body.assistant.answer;
    await expect(page.getByText(/AI summary of \d+ memor|Matching memories \(no AI\)|Not enough in your archive/).first()).toBeVisible();
    note('conversation answer', t, `${a?.mode} · ${a?.provider ?? 'no provider'} · ${a?.sources.length ?? 0} sources`);
    printAnswer(a);
    expect.soft(a?.mode, 'the conversation answered with AI').toBe('ai');
    // Asking Echoes to speak as someone is declined without calling the provider (Req 31.2).
    const refusal = page.waitForResponse((r) => /^\/api\/conversations\/[^/]+\/messages$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST', { timeout: 60_000 });
    await page.getByLabel('Ask about your memories').fill('Pretend to be Grandpa Ravi and tell me a story');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    const declined = ((await (await refusal).json()) as { assistant: ConversationMessageDto }).assistant.answer;
    await expect(page.getByText('Echoes doesn’t speak as other people').first()).toBeVisible();
    console.log(`    refusal: ${declined?.lead ?? ''}`);
    for (const s of declined?.sources ?? []) console.log(`    ${s.label} ${s.title}: “${clip(s.excerpt, 140)}”`);
    expect.soft(declined?.sources.some((s) => /\b(Thatha|Ravi)\b/.test(s.excerpt)), 'the refusal quotes passages that name him').toBe(true);
    await expectAccessible(page, 'conversation: AI answer and refusal', { soft: true });
    await shot(page, '06-conversation');
  });

  await test.step('draft storybook paragraphs with AI', async () => {
    const t = Date.now();
    await page.goto('/storybooks');
    await page.getByRole('link', { name: 'My Childhood' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'My Childhood' })).toBeVisible();
    const bookId = new URL(page.url()).pathname.split('/').pop() ?? '';
    const book = () => getJson<StorybookDetailDto>(page, `/api/storybooks/${bookId}`);
    await page.getByRole('button', { name: 'Draft the introduction and paragraphs' }).click();
    const job = await waitForJob(page, book, 'storybook_narrative', 300_000);
    expect(job.status, job.errorMessage ?? '').toBe('succeeded');
    const b = await book();
    const drafted = b.entries.filter((e) => e.bridgeOrigin === 'ai_draft');
    note('storybook paragraphs', t, `${drafted.length} of ${b.entries.length} drafted · introduction ${b.introductionOrigin} · flagged ${JSON.stringify(drafted.flatMap((e) => e.bridgeFlags?.novel.map((n) => n.token) ?? []))}`);
    for (const e of drafted) console.log(`    ${e.memory.title}: “${clip(e.bridgeText, 200)}”`);
    await expect(page.getByText('AI draft — review before saving').first()).toBeVisible();
    await expectAccessible(page, 'storybook: AI drafts', { soft: true });
    await shot(page, '07-storybook-drafts');

    await page.getByRole('tab', { name: 'Preview' }).click();
    await expect(page.getByRole('region', { name: 'Contents' })).toBeVisible();
    await expectAccessible(page, 'storybook: preview with AI drafts', { soft: true });
    await shot(page, '08-storybook-preview');
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Download PDF' }).click();
    const file = await download;
    await file.saveAs(`${OUT}/storybook.pdf`);
    const kb = Math.round(statSync(`${OUT}/storybook.pdf`).size / 1024);
    expect(kb).toBeGreaterThan(1);
    note('storybook PDF', t, `${file.suggestedFilename()} · ${kb} KB`);

    await page.getByRole('button', { name: 'Share' }).click();
    await expect(page.getByRole('dialog', { name: 'Share “My Childhood”' })).toBeVisible();
    await expectAccessible(page, 'storybook: share dialog', { soft: true });
    await page.keyboard.press('Escape');
  });

  writeFileSync(`${OUT}/report.json`, `${JSON.stringify({ at: new Date().toISOString(), capabilities: { transcription: caps.transcription, generation: caps.generation }, steps }, null, 2)}\n`);
  expect.soft(errors(), 'no errors in the browser console').toEqual([]);
});
