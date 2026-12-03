// TanStack Query hooks per resource (design.md §19). Server state lives here and nowhere else.
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
  CapabilitiesDto,
  ChapterDto,
  ConsentStateDto,
  ConversationDetailDto,
  ConversationSummaryDto,
  HeuristicSuggestionsDto,
  MemoryDetailDto,
  MemoryStatsDto,
  MemorySummaryDto,
  Paged,
  PersonDetailDto,
  PersonDto,
  PlaceDetailDto,
  PlaceDto,
  SessionUserDto,
  ShareSummaryDto,
  SharedItemDto,
  SharedItemSummaryDto,
  StorybookDetailDto,
  StorybookSummaryDto,
  TagDto,
  TimelineDto,
  UsageDto,
} from '#shared/api-types.ts';
import type { ConsentCapability } from '#shared/vocab.ts';
import { api, qs } from './client.ts';

export const keys = {
  session: ['session'] as const,
  capabilities: ['capabilities'] as const,
  consents: ['consents'] as const,
  memories: (params: Record<string, unknown>) => ['memories', params] as const,
  memory: (id: string) => ['memory', id] as const,
  stats: ['memory-stats'] as const,
  dashboard: ['dashboard'] as const,
  people: ['people'] as const,
  person: (id: string) => ['person', id] as const,
  places: ['places'] as const,
  place: (id: string) => ['place', id] as const,
  tags: ['tags'] as const,
  chapters: ['chapters'] as const,
  timeline: (params: Record<string, unknown>) => ['timeline', params] as const,
  conversations: ['conversations'] as const,
  conversation: (id: string) => ['conversation', id] as const,
  storybooks: ['storybooks'] as const,
  storybook: (id: string) => ['storybook', id] as const,
  shares: ['shares'] as const,
  shared: ['shared'] as const,
  sharedItem: (id: string) => ['shared-item', id] as const,
  usage: ['usage'] as const,
};

/** After a change to memories, refresh everything that shows them. */
export function invalidateArchive(qc: QueryClient): void {
  for (const k of ['memories', 'memory', 'memory-stats', 'dashboard', 'timeline', 'person', 'place', 'people', 'places', 'tags', 'chapters', 'storybook', 'storybooks']) {
    void qc.invalidateQueries({ queryKey: [k] });
  }
}

export function useSession() {
  return useQuery({
    queryKey: keys.session,
    queryFn: () => api<{ user: SessionUserDto | null }>('/api/auth/session'),
    staleTime: 60_000,
  });
}

export function useCapabilities() {
  return useQuery({ queryKey: keys.capabilities, queryFn: () => api<CapabilitiesDto>('/api/capabilities'), staleTime: 5 * 60_000 });
}

export function useConsents() {
  return useQuery({ queryKey: keys.consents, queryFn: () => api<{ consents: Record<ConsentCapability, ConsentStateDto> }>('/api/consents') });
}

export function useSetConsent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { capability: ConsentCapability; granted: boolean }) => api<{ consents: Record<ConsentCapability, ConsentStateDto> }>('/api/consents', { method: 'POST', json: v }),
    onSuccess: (data) => qc.setQueryData(keys.consents, data),
  });
}

export interface MemoryListParams {
  kind?: string[];
  category?: string[];
  people?: string[];
  places?: string[];
  tags?: string[];
  chapter?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  q?: string | undefined;
  sort?: string | undefined;
  trash?: boolean;
}

export function useMemoryList(params: MemoryListParams) {
  return useInfiniteQuery({
    queryKey: keys.memories(params as Record<string, unknown>),
    queryFn: ({ pageParam }) =>
      api<Paged<MemorySummaryDto>>(
        `/api/memories${qs({ kind: params.kind, category: params.category, people: params.people, places: params.places, tags: params.tags, chapter: params.chapter, from: params.from, to: params.to, q: params.q, sort: params.sort, trash: params.trash ? 'true' : undefined, cursor: pageParam })}`,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}

/** A memory, refreshed every 2.5 s while any of its jobs or files are still processing (Req 13.4). */
export function useMemory(id: string | undefined, opts: { includeTrashed?: boolean } = {}) {
  return useQuery({
    queryKey: keys.memory(id ?? ''),
    queryFn: () => api<MemoryDetailDto>(`/api/memories/${id}${opts.includeTrashed ? '?trash=true' : ''}`),
    enabled: !!id,
    refetchInterval: (q) => {
      const d = q.state.data;
      if (!d) return false;
      const busy = d.jobs.some((j) => j.status === 'queued' || j.status === 'running') || d.media.some((m) => m.status === 'uploaded' || m.status === 'processing');
      return busy ? 2_500 : false;
    },
  });
}

export function useStats() {
  return useQuery({ queryKey: keys.stats, queryFn: () => api<MemoryStatsDto>('/api/memories/stats') });
}

export function useDashboard() {
  return useQuery({ queryKey: keys.dashboard, queryFn: () => api<{ recent: MemorySummaryDto[]; attention: MemorySummaryDto[]; onThisDay: MemorySummaryDto[] }>('/api/dashboard') });
}

export function usePeople() {
  return useQuery({ queryKey: keys.people, queryFn: async () => (await api<{ people: PersonDto[] }>('/api/people')).people });
}
export function usePerson(id: string | undefined) {
  return useQuery({ queryKey: keys.person(id ?? ''), queryFn: () => api<PersonDetailDto>(`/api/people/${id}`), enabled: !!id });
}
export function usePlaces() {
  return useQuery({ queryKey: keys.places, queryFn: async () => (await api<{ places: PlaceDto[] }>('/api/places')).places });
}
export function usePlace(id: string | undefined) {
  return useQuery({ queryKey: keys.place(id ?? ''), queryFn: () => api<PlaceDetailDto>(`/api/places/${id}`), enabled: !!id });
}
export function useTags() {
  return useQuery({ queryKey: keys.tags, queryFn: async () => (await api<{ tags: TagDto[] }>('/api/tags')).tags });
}
export function useChapters() {
  return useQuery({ queryKey: keys.chapters, queryFn: async () => (await api<{ chapters: ChapterDto[] }>('/api/chapters')).chapters });
}

export interface TimelineParams {
  kind?: string[];
  people?: string[];
  places?: string[];
  tags?: string[];
  chapter?: string | undefined;
  category?: string[];
  q?: string | undefined;
}
export function useTimeline(params: TimelineParams) {
  return useQuery({
    queryKey: keys.timeline(params as Record<string, unknown>),
    queryFn: () => api<TimelineDto>(`/api/timeline${qs({ kind: params.kind, people: params.people, places: params.places, tags: params.tags, chapter: params.chapter, category: params.category, q: params.q })}`),
    placeholderData: keepPreviousData,
  });
}

export function useConversations() {
  return useQuery({ queryKey: keys.conversations, queryFn: async () => (await api<{ conversations: ConversationSummaryDto[] }>('/api/conversations')).conversations });
}
export function useConversation(id: string | undefined) {
  return useQuery({ queryKey: keys.conversation(id ?? ''), queryFn: () => api<ConversationDetailDto>(`/api/conversations/${id}`), enabled: !!id });
}

export function useStorybooks() {
  return useQuery({ queryKey: keys.storybooks, queryFn: async () => (await api<{ storybooks: StorybookSummaryDto[] }>('/api/storybooks')).storybooks });
}
export function useStorybook(id: string | undefined) {
  return useQuery({
    queryKey: keys.storybook(id ?? ''),
    queryFn: () => api<StorybookDetailDto>(`/api/storybooks/${id}`),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data?.jobs.some((j) => j.status === 'queued' || j.status === 'running') ? 2_500 : false),
  });
}

export function useShares() {
  return useQuery({
    queryKey: keys.shares,
    queryFn: async () => (await api<{ shares: (ShareSummaryDto & { target: { kind: 'storybook' | 'memory'; id: string; title: string } })[] }>('/api/shares')).shares,
  });
}
export function useSharedWithMe() {
  return useQuery({ queryKey: keys.shared, queryFn: async () => (await api<{ items: SharedItemSummaryDto[] }>('/api/shared')).items });
}
export function useSharedItem(id: string | undefined) {
  return useQuery({ queryKey: keys.sharedItem(id ?? ''), queryFn: () => api<SharedItemDto>(`/api/shared/${id}`), enabled: !!id, retry: false });
}
export function useUsage() {
  return useQuery({ queryKey: keys.usage, queryFn: () => api<UsageDto>('/api/account/usage') });
}

/** Names and years found in the latest transcript by plain matching, not AI (Req 20.3). */
export function useHeuristics(memoryId: string, transcriptId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['heuristics', memoryId, transcriptId],
    queryFn: () => api<HeuristicSuggestionsDto>(`/api/memories/${memoryId}/suggestions/heuristic`),
    enabled: enabled && transcriptId !== null,
  });
}

export function useConsentHistory() {
  return useQuery({
    queryKey: ['consent-history'],
    queryFn: async () => (await api<{ history: { capability: ConsentCapability; granted: boolean; statementVersion: string; providerLabel: string | null; createdAt: string }[] }>('/api/consents/history')).history,
  });
}
