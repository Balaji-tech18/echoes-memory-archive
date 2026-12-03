import { readFileSync } from 'node:fs';
import type { TestUser } from './test-app.ts';

export const FIXTURES = 'tests/fixtures/media';

export function fixture(name: string): Buffer {
  return readFileSync(`${FIXTURES}/${name}`);
}

/** The two-step upload the web app performs: initialize, then PUT the raw bytes. */
export async function upload(user: TestUser, memoryId: string, name: string, mediaType: 'image' | 'audio' | 'video' | 'document', data: Buffer = fixture(name)) {
  const init = await user.request(`/api/memories/${memoryId}/media`, {
    method: 'POST',
    json: { fileName: name, declaredType: 'application/octet-stream', sizeBytes: data.length, mediaType, consentConfirmed: true },
  });
  if (init.status !== 201) return { initStatus: init.status, initBody: await init.json(), status: 0, body: null as any, assetId: null as string | null };
  const created = (await init.json()) as { asset: { id: string }; uploadUrl: string };
  const res = await user.request(created.uploadUrl, { method: 'PUT', body: new Uint8Array(data), headers: { 'content-type': 'application/octet-stream' } });
  return { initStatus: 201, initBody: created, status: res.status, body: (await res.json()) as any, assetId: created.asset.id };
}
