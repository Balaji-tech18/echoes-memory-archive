// Add a memory (Req 6–8): write it, upload files, or record your voice.
import { useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Tab, TabList, TabPanel, Tabs } from 'react-aria-components';
import { Lightbulb, Mic, PenLine, Upload } from 'lucide-react';
import type { MemoryDetailDto } from '#shared/api-types.ts';
import type { MemoryKind } from '#shared/vocab.ts';
import { api, ApiError, errorMessage } from '../../api/client.ts';
import { invalidateArchive } from '../../api/queries.ts';
import { Button } from '../../components/ui/Button.tsx';
import { Checkbox, focusFirstInvalid, TextField } from '../../components/ui/Field.tsx';
import { Notice, PageHeader } from '../../components/ui/Feedback.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { Recorder, type Recording } from '../../components/audio/Recorder.tsx';
import { emptyMemoryForm, MemoryFields, toCreateBody, type MemoryFormState } from '../../components/memory/MemoryForm.tsx';
import { mediaTypeOf, UploadDropZone, UploadList, uploadFile, useUploads } from '../../components/memory/Uploads.tsx';
import { useDocumentTitle, useSessionDraft } from '../../lib/hooks.ts';
import { STORY_PROMPTS } from '../dashboard/DashboardPage.tsx';

const tabClass = 'flex min-h-11 cursor-pointer items-center gap-2 rounded-input px-4 text-base font-semibold text-ink-700 outline-none data-focus-visible:outline-2 data-focus-visible:outline-amber-700 data-hovered:bg-parchment-200 data-selected:bg-ink-900 data-selected:text-ivory-50';

function WriteTab({ initialPrompt }: { initialPrompt: string | null }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const form = useRef<HTMLFormElement>(null);
  const [value, setValue] = useState<MemoryFormState>(() => ({ ...emptyMemoryForm('written'), body: initialPrompt ? '' : '' }));
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const draft = useSessionDraft('write', value, 10_000);
  const [prompt, setPrompt] = useState(initialPrompt ?? STORY_PROMPTS[0] ?? '');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setMessage(null);
    try {
      const created = await api<MemoryDetailDto>('/api/memories', { method: 'POST', json: toCreateBody(value) });
      draft.clear();
      invalidateArchive(qc);
      void navigate(`/memories/${created.id}`, { state: { saved: true } });
    } catch (error) {
      // Everything typed stays in the form (Req 6.3, 49.1).
      if (error instanceof ApiError && Object.keys(error.fieldErrors).length) {
        setErrors(error.fieldErrors);
        focusFirstInvalid(form.current);
      } else setMessage(errorMessage(error));
      setBusy(false);
    }
  };

  return (
    <form ref={form} onSubmit={(e) => void submit(e)} noValidate className="space-y-6">
      {draft.restorable && (draft.restorable.title || draft.restorable.body) && (
        <Notice
          tone="info"
          title="You have an unsaved draft"
          action={
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                onPress={() => {
                  if (draft.restorable) setValue(draft.restorable);
                  draft.dismiss();
                }}
              >
                Restore it
              </Button>
              <Button variant="quiet" size="sm" onPress={draft.clear}>
                Discard
              </Button>
            </div>
          }
        >
          Echoes kept what you were writing before the page reloaded.
        </Notice>
      )}
      <aside className="flex flex-col gap-3 rounded-card bg-parchment-100 p-4 sm:flex-row sm:items-center">
        <Lightbulb aria-hidden="true" className="size-6 shrink-0 text-amber-700" />
        <p className="flex-1 font-display text-lg italic text-ink-900">{prompt}</p>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onPress={() => setValue((v) => ({ ...v, body: v.body ? `${v.body}\n\n${prompt}\n` : `${prompt}\n` }))}>
            Use this prompt
          </Button>
          <Button variant="quiet" size="sm" onPress={() => setPrompt(STORY_PROMPTS[(STORY_PROMPTS.indexOf(prompt) + 1) % STORY_PROMPTS.length] ?? '')}>
            Another
          </Button>
        </div>
      </aside>
      {message && <Notice tone="danger">{message}</Notice>}
      <MemoryFields
        value={value}
        onChange={setValue}
        errors={errors}
        kinds={[
          { id: 'written', label: 'A written memory' },
          { id: 'letter', label: 'A letter (typed out)' },
          { id: 'event', label: 'A life event' },
        ]}
      />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" size="lg" isDisabled={busy}>
          {busy ? 'Saving…' : 'Save memory'}
        </Button>
        <p className="self-center text-sm text-ink-700">Your draft is kept in this browser until you save.</p>
      </div>
    </form>
  );
}

function UploadTab() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { announce } = useAnnouncer();
  const uploads = useUploads();
  const [consented, setConsented] = useState(false);
  const [together, setTogether] = useState(false);
  const [title, setTitle] = useState('');
  const [createdIds, setCreatedIds] = useState<string[]>([]);

  const kindFor = (type: ReturnType<typeof mediaTypeOf>): MemoryKind => (type === 'image' ? 'photo' : type === 'audio' ? 'voice' : type === 'video' ? 'video' : 'document');

  const onFiles = async (files: File[]) => {
    const keyed = files.map((f) => ({ file: f, key: uploads.add(f), type: mediaTypeOf(f) }));
    for (const k of keyed) if (!k.type) uploads.update(k.key, { status: 'failed', error: 'Echoes can’t keep this kind of file. Use photos, recordings, videos or PDFs.' });
    const valid = keyed.filter((k) => k.type);
    if (valid.length === 0) return;
    try {
      if (together) {
        const first = valid[0];
        const m = await api<MemoryDetailDto>('/api/memories', { method: 'POST', json: { kind: first?.type === 'document' || valid.every((v) => v.type === 'image') && valid.length > 1 ? 'letter' : kindFor(first?.type ?? null), title: title.trim() || first?.file.name.replace(/\.[^.]+$/, '') || 'Untitled' } });
        setCreatedIds((ids) => [...ids, m.id]);
        for (const k of valid) await uploadFile(m.id, k.file, k.file.name, k.type ?? 'document', (p) => uploads.update(k.key, p));
      } else {
        await Promise.all(
          valid.map(async (k) => {
            const m = await api<MemoryDetailDto>('/api/memories', { method: 'POST', json: { kind: kindFor(k.type), title: k.file.name.replace(/\.[^.]+$/, '').slice(0, 200) || 'Untitled' } });
            setCreatedIds((ids) => [...ids, m.id]);
            await uploadFile(m.id, k.file, k.file.name, k.type ?? 'document', (p) => uploads.update(k.key, p));
          }),
        );
      }
      announce('Uploads finished. Check each file’s status below.');
    } catch (error) {
      announce(errorMessage(error));
    } finally {
      invalidateArchive(qc);
    }
  };

  return (
    <div className="space-y-5">
      <p className="text-lg text-ink-700">Each file becomes its own memory, ready for a title, date and the people in it. Choose “keep together” for the pages of one letter or album.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Checkbox isSelected={together} onChange={setTogether}>
          Keep these files together as one memory (for example the pages of a letter)
        </Checkbox>
        {together && <TextField label="Title for the memory" value={title} onChange={setTitle} />}
      </div>
      <UploadDropZone onFiles={(f) => void onFiles(f)} consented={consented} onConsentedChange={setConsented} />
      <UploadList items={uploads.items} />
      {createdIds.length > 0 && (
        <div className="flex flex-wrap gap-3">
          <Button onPress={() => void navigate(createdIds.length === 1 ? `/memories/${createdIds[0]}` : '/vault?sort=added_desc')}>{createdIds.length === 1 ? 'Open the memory' : 'See them in the vault'}</Button>
        </div>
      )}
    </div>
  );
}

function RecordTab({ prompt, onAlternative }: { prompt: string | null; onAlternative: (k: 'upload' | 'write') => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const uploads = useUploads();
  const [title, setTitle] = useState(prompt ? prompt.slice(0, 120) : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [memoryId, setMemoryId] = useState<string | null>(null);

  const save = async (r: Recording) => {
    setSaving(true);
    setError(null);
    try {
      // The memory is created once; a failed upload can be retried into the same memory (Req 8.6).
      const id =
        memoryId ??
        (await api<MemoryDetailDto>('/api/memories', { method: 'POST', json: { kind: 'voice', title: title.trim() || `Voice recording, ${new Date().toLocaleDateString()}`, originalMedium: 'born_digital' } })).id;
      setMemoryId(id);
      const ext = r.mimeType.includes('mp4') ? 'm4a' : r.mimeType.includes('ogg') ? 'ogg' : 'webm';
      const key = uploads.add({ name: `recording.${ext}`, size: r.blob.size, type: r.mimeType });
      const asset = await uploadFile(id, r.blob, `recording.${ext}`, 'audio', (p) => uploads.update(key, p), { durationMs: r.durationMs, peaks: r.peaks });
      invalidateArchive(qc);
      if (asset && asset.status === 'ready') void navigate(`/studio/${id}`, { state: { saved: true } });
      else if (!asset) setError('The recording didn’t upload. It’s still here: try saving again.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {prompt && <p className="font-display text-xl italic text-ink-900">“{prompt}”</p>}
      <TextField label="What is this recording about? (optional)" value={title} onChange={setTitle} className="max-w-xl" description="You can change it later." />
      <Recorder onSave={(r) => void save(r)} saving={saving} onAlternative={onAlternative} />
      {error && <Notice tone="danger">{error}</Notice>}
      <UploadList items={uploads.items} />
    </div>
  );
}

export default function AddMemoryPage() {
  useDocumentTitle('Add a memory');
  const [params, setParams] = useSearchParams();
  const mode = (['write', 'upload', 'record'] as const).find((m) => m === params.get('mode')) ?? 'write';
  const prompt = params.get('prompt');
  const select = (m: string) => {
    const next = new URLSearchParams(params);
    next.set('mode', m);
    setParams(next, { replace: true });
  };
  return (
    <div>
      <PageHeader eyebrow="Preserve" title="Add a memory" description="Write it down, upload what you have, or simply tell it." />
      <Tabs selectedKey={mode} onSelectionChange={(k) => select(String(k))}>
        <TabList aria-label="How to add a memory" className="mb-8 flex flex-wrap gap-2 rounded-card bg-parchment-100 p-1.5">
          <Tab id="write" className={tabClass}>
            <PenLine aria-hidden="true" className="size-5" /> Write
          </Tab>
          <Tab id="upload" className={tabClass}>
            <Upload aria-hidden="true" className="size-5" /> Upload
          </Tab>
          <Tab id="record" className={tabClass}>
            <Mic aria-hidden="true" className="size-5" /> Record
          </Tab>
        </TabList>
        <TabPanel id="write" className="outline-none">
          <WriteTab initialPrompt={prompt} />
        </TabPanel>
        <TabPanel id="upload" className="outline-none">
          <UploadTab />
        </TabPanel>
        <TabPanel id="record" className="outline-none">
          <RecordTab prompt={prompt} onAlternative={(k) => select(k)} />
        </TabPanel>
      </Tabs>
    </div>
  );
}
