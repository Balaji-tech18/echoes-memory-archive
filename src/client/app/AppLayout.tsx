// The signed-in app shell (Req 46.2): a sidebar from 1024px, a collapsible rail from 768px, and a
// bottom bar with a central Record action on phones. Skip link, offline banner and the notice that
// names AI features this server doesn't offer (Req 48.3).
import { useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Archive, BookOpen, CalendarDays, Ellipsis, House, LogOut, MessagesSquare, Mic, PanelLeft, Plus, Search, Settings, Share2, Trash2, Users, WifiOff } from 'lucide-react';
import { Menu, MenuItem, MenuTrigger, Popover, Button as AriaButton } from 'react-aria-components';
import { api } from '../api/client.ts';
import { useCapabilities, useSession } from '../api/queries.ts';
import { cn } from '../components/ui/cn.ts';
import { EchoMark, Notice } from '../components/ui/Feedback.tsx';
import { Button } from '../components/ui/Button.tsx';
import { formatDateTime } from '../lib/format.ts';
import { clearAllDrafts, useOnline } from '../lib/hooks.ts';

interface NavItem {
  to: string;
  label: string;
  icon: typeof House;
}

const GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: 'Your archive',
    items: [
      { to: '/home', label: 'Home', icon: House },
      { to: '/vault', label: 'Memory Vault', icon: Archive },
      { to: '/timeline', label: 'Timeline', icon: CalendarDays },
      { to: '/people', label: 'People & places', icon: Users },
    ],
  },
  {
    label: 'Preserve',
    items: [
      { to: '/add', label: 'Add a memory', icon: Plus },
      { to: '/studio', label: 'Voice to Story', icon: Mic },
    ],
  },
  {
    label: 'Explore',
    items: [
      { to: '/search', label: 'Echo Search', icon: Search },
      { to: '/conversations', label: 'Conversations', icon: MessagesSquare },
      { to: '/storybooks', label: 'Storybooks', icon: BookOpen },
    ],
  },
  {
    label: 'Account',
    items: [
      { to: '/shared', label: 'Shared with me', icon: Share2 },
      { to: '/trash', label: 'Trash', icon: Trash2 },
      { to: '/settings', label: 'Settings & privacy', icon: Settings },
    ],
  },
];

const linkClass = (active: boolean, compact: boolean) =>
  cn(
    'flex min-h-11 items-center gap-3 rounded-input px-3 text-base font-semibold outline-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-300',
    active ? 'bg-midnight-800 text-gold-300' : 'text-mist-300 hover:bg-midnight-800 hover:text-ivory-100',
    compact && 'justify-center px-0',
  );

function SideNav({ compact, onSignOut }: { compact: boolean; onSignOut: () => void }) {
  return (
    <nav aria-label="Main" className="flex h-full flex-col gap-6 overflow-y-auto px-3 py-5">
      <NavLink to="/home" className={cn('flex items-center gap-3 rounded-input px-2 py-1 text-ivory-100 outline-none focus-visible:outline-2 focus-visible:outline-gold-300', compact && 'justify-center')}>
        <EchoMark className="size-9 shrink-0 text-gold-300" />
        {!compact && (
          <span>
            <span className="block font-display text-xl leading-none">Echoes</span>
            <span className="block font-mono text-[0.7rem] uppercase tracking-[0.16em] text-mist-300">Living memory archive</span>
          </span>
        )}
        {compact && <span className="sr-only">Echoes home</span>}
      </NavLink>
      {GROUPS.map((g) => (
        <div key={g.label}>
          {!compact && <p className="mb-1 px-3 font-mono text-[0.7rem] uppercase tracking-[0.16em] text-mist-300">{g.label}</p>}
          <ul className="space-y-1">
            {g.items.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.to === '/home'} aria-label={compact ? item.label : undefined} title={compact ? item.label : undefined} className={({ isActive }) => linkClass(isActive, compact)}>
                  <item.icon aria-hidden="true" className="size-5 shrink-0" />
                  {!compact && <span>{item.label}</span>}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <button type="button" onClick={onSignOut} className={cn(linkClass(false, compact), 'mt-auto w-full')} aria-label={compact ? 'Sign out' : undefined}>
        <LogOut aria-hidden="true" className="size-5 shrink-0" />
        {!compact && <span>Sign out</span>}
      </button>
    </nav>
  );
}

function BottomNav({ onSignOut }: { onSignOut: () => void }) {
  const navigate = useNavigate();
  const item = (to: string, label: string, Icon: typeof House) => (
    <NavLink to={to} end={to === '/home'} className={({ isActive }) => cn('flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[0.75rem] font-semibold outline-none focus-visible:outline-2 focus-visible:outline-gold-300', isActive ? 'text-gold-300' : 'text-mist-300')}>
      <Icon aria-hidden="true" className="size-6" />
      {label}
    </NavLink>
  );
  const more = GROUPS.flatMap((g) => g.items).filter((i) => !['/home', '/vault', '/search'].includes(i.to));
  return (
    <nav aria-label="Main" className="theme-dark fixed inset-x-0 bottom-0 z-40 flex items-stretch border-t border-midnight-800 bg-midnight-950 px-1 pb-[env(safe-area-inset-bottom)] md:hidden">
      {item('/home', 'Home', House)}
      {item('/vault', 'Vault', Archive)}
      <div className="flex flex-1 justify-center">
        <NavLink to="/add?mode=record" aria-label="Record a memory" className="-mt-5 flex size-16 items-center justify-center rounded-full bg-amber-400 text-midnight-950 shadow-lifted outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-300">
          <Mic aria-hidden="true" className="size-7" />
        </NavLink>
      </div>
      {item('/search', 'Search', Search)}
      <MenuTrigger>
        <AriaButton className="flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[0.75rem] font-semibold text-mist-300 outline-none data-focus-visible:outline-2 data-focus-visible:outline-gold-300">
          <Ellipsis aria-hidden="true" className="size-6" />
          More
        </AriaButton>
        <Popover placement="top end" className="w-64 rounded-card border border-midnight-800 bg-midnight-900 shadow-lifted">
          <Menu
            aria-label="More pages"
            className="p-1 outline-none"
            onAction={(key) => {
              if (key === 'sign-out') onSignOut();
              else void navigate(String(key));
            }}
          >
            {more.map((i) => (
              <MenuItem key={i.to} id={i.to} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-input px-3 text-base text-ivory-100 outline-none data-focused:bg-midnight-800">
                <i.icon aria-hidden="true" className="size-5 text-gold-300" />
                {i.label}
              </MenuItem>
            ))}
            <MenuItem id="sign-out" className="flex min-h-11 cursor-pointer items-center gap-3 rounded-input px-3 text-base text-ivory-100 outline-none data-focused:bg-midnight-800">
              <LogOut aria-hidden="true" className="size-5 text-gold-300" />
              Sign out
            </MenuItem>
          </Menu>
        </Popover>
      </MenuTrigger>
    </nav>
  );
}

function AiNotice() {
  const caps = useCapabilities();
  const [hidden, setHidden] = useState(() => sessionStorage.getItem('echoes-ai-notice') === 'hidden');
  if (hidden || !caps.data) return null;
  const missing = [!caps.data.transcription.available && 'automatic transcription', !caps.data.generation.available && 'AI story drafts and summaries', !caps.data.embeddings.available && 'meaning-based search'].filter(Boolean) as string[];
  if (missing.length === 0) return null;
  return (
    <Notice
      tone="info"
      className="mb-6"
      title={`This server doesn’t offer ${missing.join(', ')}.`}
      action={
        <Button
          variant="secondary"
          size="sm"
          onPress={() => {
            sessionStorage.setItem('echoes-ai-notice', 'hidden');
            setHidden(true);
          }}
        >
          Dismiss
        </Button>
      }
    >
      Everything still works by hand: type transcripts, write stories yourself, and search by names, words and years. Nothing is presented as AI output unless an AI service really produced it.
    </Notice>
  );
}

export default function AppLayout() {
  const session = useSession();
  const location = useLocation();
  const qc = useQueryClient();
  const online = useOnline();
  const [railOpen, setRailOpen] = useState(false);

  if (session.isPending) {
    return (
      <div role="status" className="flex min-h-dvh items-center justify-center text-ink-700">
        <EchoMark className="size-12 animate-pulse text-amber-700" />
        <span className="sr-only">Opening your archive…</span>
      </div>
    );
  }
  const user = session.data?.user;
  if (!user) return <Navigate to={`/sign-in?returnTo=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (!user.onboardingCompleted) return <Navigate to={`/onboarding?returnTo=${encodeURIComponent(location.pathname + location.search)}`} replace />;

  const signOut = async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    clearAllDrafts();
    qc.clear();
    window.location.assign('/');
  };

  return (
    <div className="min-h-dvh md:flex">
      <a href="#main" className="sr-only z-[70] rounded-input bg-amber-700 px-4 py-3 font-semibold text-ivory-50 focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        Skip to content
      </a>
      {/* Rail (768–1023px), expandable; full sidebar from 1024px. */}
      <aside className={cn('theme-dark sticky top-0 hidden h-dvh shrink-0 bg-midnight-950 md:block', railOpen ? 'w-[264px]' : 'w-20 lg:w-[264px]')}>
        <div className="hidden h-full lg:block">
          <SideNav compact={false} onSignOut={() => void signOut()} />
        </div>
        <div className="flex h-full flex-col lg:hidden">
          <button type="button" aria-expanded={railOpen} aria-label={railOpen ? 'Collapse navigation' : 'Expand navigation'} onClick={() => setRailOpen((v) => !v)} className="mx-3 mt-3 flex min-h-11 items-center justify-center rounded-input text-mist-300 outline-none hover:bg-midnight-800 focus-visible:outline-2 focus-visible:outline-gold-300">
            <PanelLeft aria-hidden="true" className="size-5" />
          </button>
          <SideNav compact={!railOpen} onSignOut={() => void signOut()} />
        </div>
      </aside>
      <div className="min-w-0 flex-1 pb-24 md:pb-0">
        {user.isDemo && (
          <div className="bg-chapter-amber px-4 py-2 text-center text-sm text-ink-900">
            This is a private demo archive with sample content. It will be deleted {user.demoExpiresAt ? `on ${formatDateTime(user.demoExpiresAt)}` : 'within 24 hours'}.
          </div>
        )}
        {!online && (
          <div role="status" className="flex items-center justify-center gap-2 bg-ink-900 px-4 py-2 text-sm text-ivory-50">
            <WifiOff aria-hidden="true" className="size-4" /> You’re offline. Echoes will reconnect and refresh when the connection is back; nothing you typed is lost.
          </div>
        )}
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1200px] px-4 py-6 outline-none sm:px-6 md:py-10 lg:px-10">
          <AiNotice />
          <Outlet />
        </main>
      </div>
      <BottomNav onSignOut={() => void signOut()} />
    </div>
  );
}
