// Wraps every page: router integration for React Aria links, the person's text-size and motion
// preferences (Req 47.6), and scroll restoration.
import { useEffect } from 'react';
import { Outlet, ScrollRestoration, useHref, useNavigate, type NavigateOptions } from 'react-router';
import { RouterProvider } from 'react-aria-components';
import { useSession } from '../api/queries.ts';

declare module 'react-aria-components' {
  interface RouterConfig {
    routerOptions: NavigateOptions;
  }
}

export function RootLayout() {
  const navigate = useNavigate();
  const session = useSession();
  const user = session.data?.user;
  useEffect(() => {
    const html = document.documentElement;
    html.dataset['textScale'] = user?.textScale ?? 'standard';
    html.dataset['motion'] = user?.motion ?? 'system';
  }, [user?.textScale, user?.motion]);
  return (
    <RouterProvider navigate={(to, options) => void navigate(to, options)} useHref={useHref}>
      <Outlet />
      <ScrollRestoration />
    </RouterProvider>
  );
}
