// App root: data providers and the router (design.md §19).
import { MutationCache, onlineManager, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import { ApiError } from '../api/client.ts';
import { keys } from '../api/queries.ts';
import { AnnouncerProvider } from '../components/ui/LiveRegion.tsx';
import { router } from './router.tsx';

function onAuthError(error: unknown, client: QueryClient) {
  // A 401 anywhere means the session ended: refresh it so the guards send the person to sign in.
  if (error instanceof ApiError && error.status === 401) void client.invalidateQueries({ queryKey: keys.session });
}

export function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: (e) => onAuthError(e, client) }),
    mutationCache: new MutationCache({ onError: (e) => onAuthError(e, client) }),
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        refetchOnWindowFocus: false,
        retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
        networkMode: 'online',
      },
      mutations: { networkMode: 'online', retry: false },
    },
  });
  return client;
}

const queryClient = createQueryClient();
// Queries pause while offline and resume when the connection returns (Req 49.2).
onlineManager.setEventListener((setOnline) => {
  const on = () => setOnline(true);
  const off = () => setOnline(false);
  window.addEventListener('online', on);
  window.addEventListener('offline', off);
  return () => {
    window.removeEventListener('online', on);
    window.removeEventListener('offline', off);
  };
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AnnouncerProvider>
        <RouterProvider router={router} />
      </AnnouncerProvider>
    </QueryClientProvider>
  );
}
