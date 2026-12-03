// Starts one private demo archive for the suite (Req 48.4) and waits until its sample photos and
// recordings are processed, then saves the session for the tests that use it.
import { mkdirSync } from 'node:fs';
import { request, type FullConfig } from '@playwright/test';
import { DEMO_STATE } from './helpers.ts';

export default async function globalSetup(config: FullConfig): Promise<void> {
  const baseURL = config.projects[0]?.use.baseURL ?? 'http://localhost:4173';
  mkdirSync('.cache/e2e', { recursive: true });
  const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } });
  const started = await api.post('/api/demo/start', { data: {} });
  if (started.status() !== 201) throw new Error(`demo start failed: ${started.status()} ${await started.text()}`);
  const deadline = Date.now() + 120_000;
  for (;;) {
    const res = await api.get('/api/memories?limit=30');
    const body = (await res.json()) as { items: { cover: { status: string } | null }[] };
    if (body.items.length > 0 && body.items.every((m) => !m.cover || m.cover.status === 'ready' || m.cover.status === 'failed')) break;
    if (Date.now() > deadline) throw new Error('the demo archive was not processed in time');
    await new Promise((r) => setTimeout(r, 1_000));
  }
  await api.storageState({ path: DEMO_STATE });
  await api.dispose();
}
