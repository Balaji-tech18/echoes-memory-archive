// Routes, each page loaded on demand (Req 46.1, 50.2). Deep links and back/forward work everywhere.
import { createBrowserRouter, type RouteObject } from 'react-router';
import { RootLayout } from './RootLayout.tsx';
import { RouteError } from './RouteError.tsx';

type PageModule = { default: React.ComponentType };
const page = (load: () => Promise<PageModule>): Pick<RouteObject, 'lazy'> => ({
  lazy: async () => ({ Component: (await load()).default }),
});

export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <RouteError />,
    children: [
      { index: true, ...page(() => import('../features/landing/LandingPage.tsx')) },
      { path: 'sign-in', ...page(() => import('../features/auth/SignInPage.tsx')) },
      { path: 'sign-up', ...page(() => import('../features/auth/SignUpPage.tsx')) },
      { path: 'recover', ...page(() => import('../features/auth/RecoverPage.tsx')) },
      { path: 'invite', ...page(() => import('../features/sharing/InvitePage.tsx')) },
      { path: 'privacy', ...page(() => import('../features/settings/PrivacyPage.tsx')) },
      { path: 'onboarding', ...page(() => import('../features/onboarding/OnboardingPage.tsx')) },
      {
        ...page(() => import('./AppLayout.tsx')),
        children: [
          { path: 'home', ...page(() => import('../features/dashboard/DashboardPage.tsx')) },
          { path: 'vault', ...page(() => import('../features/vault/VaultPage.tsx')) },
          { path: 'trash', ...page(() => import('../features/vault/TrashPage.tsx')) },
          { path: 'add', ...page(() => import('../features/add/AddMemoryPage.tsx')) },
          { path: 'memories/:id', ...page(() => import('../features/memory/MemoryPage.tsx')) },
          { path: 'studio', ...page(() => import('../features/studio/StudioPage.tsx')) },
          { path: 'studio/:id', ...page(() => import('../features/studio/StudioPage.tsx')) },
          { path: 'search', ...page(() => import('../features/search/SearchPage.tsx')) },
          { path: 'timeline', ...page(() => import('../features/timeline/TimelinePage.tsx')) },
          { path: 'conversations', ...page(() => import('../features/conversations/ConversationsPage.tsx')) },
          { path: 'conversations/:id', ...page(() => import('../features/conversations/ConversationsPage.tsx')) },
          { path: 'people', ...page(() => import('../features/people/PeoplePage.tsx')) },
          { path: 'people/:id', ...page(() => import('../features/people/PersonPage.tsx')) },
          { path: 'places/:id', ...page(() => import('../features/people/PlacePage.tsx')) },
          { path: 'storybooks', ...page(() => import('../features/storybooks/StorybooksPage.tsx')) },
          { path: 'storybooks/:id', ...page(() => import('../features/storybooks/StorybookPage.tsx')) },
          { path: 'shared', ...page(() => import('../features/sharing/SharedListPage.tsx')) },
          { path: 'shared/:shareId', ...page(() => import('../features/sharing/SharedItemPage.tsx')) },
          { path: 'settings', ...page(() => import('../features/settings/SettingsPage.tsx')) },
        ],
      },
      { path: '*', ...page(() => import('./NotFoundPage.tsx')) },
    ],
  },
];

export const router = createBrowserRouter(routes);
