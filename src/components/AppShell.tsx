import { useState, type ComponentType } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  RotateCcw,
  Boxes,
  ClipboardList,
  Ellipsis,
  Factory,
  History,
  House,
  LogOut,
  Plus,
  Scale,
  Settings,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useScope } from '@/lib/scope';
import { useOnline, useRealtime } from '@/lib/realtime';
import { isDemo } from '@/lib/supabase';
import { resetDemoData } from '@/demo/client';
import { ErrorBoundary } from './ErrorBoundary';
import { Modal } from './ui';

type Icon = ComponentType<{ className?: string }>;
interface NavItem {
  to: string;
  label: string;
  icon: Icon;
  owner?: boolean;
}

const MAIN_NAV: NavItem[] = [
  { to: '/', label: 'Home', icon: House },
  { to: '/stock', label: 'Stock', icon: Boxes },
  { to: '/orders', label: 'Orders', icon: ClipboardList },
  { to: '/transfers', label: 'Transfers', icon: ArrowLeftRight },
  { to: '/moves', label: 'Moves', icon: History },
];
const MORE_NAV: NavItem[] = [{ to: '/settings', label: 'Settings', icon: Settings, owner: true }];

export const ACTIONS: { to: string; label: string; icon: Icon }[] = [
  { to: '/receive', label: 'Receive stock', icon: ArrowDownToLine },
  { to: '/orders/new', label: 'New order', icon: ClipboardList },
  { to: '/transfers/new', label: 'Transfer', icon: ArrowLeftRight },
  { to: '/production', label: 'Roll → Roofing', icon: Factory },
  { to: '/adjust', label: 'Stock count', icon: Scale },
];

export function AppShell() {
  const { profile, canWrite, isOwner, signOut } = useAuth();
  const { branches, branchId, setBranchId } = useScope();
  const live = useRealtime(true);
  const online = useOnline();
  const loc = useLocation();
  const nav = useNavigate();
  const [actionsOpen, setActionsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);

  // FAB only on browsing screens so it never covers a form's submit bar.
  const showFab = canWrite && (['/', '/stock', '/orders', '/transfers', '/moves'].includes(loc.pathname) || /^\/stock\/[^/]+$/.test(loc.pathname));
  const canSwitchBranch = profile?.role !== 'staff' && branches.length > 1;

  return (
    <div className="min-h-screen md:pl-60">
      {/* Sidebar (tablet/desktop) */}
      <aside className="fixed bottom-0 left-0 top-0 z-30 hidden w-60 flex-col border-r border-steel-200 bg-white md:flex">
        <Link to="/" className="block border-b border-steel-100 p-3">
          <img src="/logo.png" alt="Doming's Steel Trading" className="h-auto w-full rounded" width={936} height={270} />
        </Link>
        <nav className="flex-1 overflow-y-auto p-2" aria-label="Main">
          {[...MAIN_NAV, ...MORE_NAV.filter((n) => !n.owner || isOwner)].map((n) => (
            <SideLink key={n.to} item={n} />
          ))}
          {canWrite && (
            <>
              <div className="mb-1 mt-4 px-3 text-xs font-semibold uppercase tracking-wide text-steel-400">Record</div>
              {ACTIONS.map((a) => (
                <SideLink key={a.to} item={a} />
              ))}
            </>
          )}
        </nav>
        <div className="border-t border-steel-100 p-3">
          <div className="truncate text-sm font-semibold">{profile?.full_name || 'User'}</div>
          <div className="truncate text-xs capitalize text-steel-500">{profile?.role}</div>
          {isDemo && (
            <button className="btn-ghost btn-sm mt-2 w-full justify-start" onClick={() => setResetOpen(true)}>
              <RotateCcw className="h-4 w-4" aria-hidden />
              <span>Reset demo data</span>
            </button>
          )}
          <button className="btn-ghost btn-sm mt-1 w-full justify-start" onClick={() => void signOut()}>
            <LogOut className="h-4 w-4" aria-hidden />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Top bar */}
      <header className="sticky top-0 z-20 border-b border-steel-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center px-4">
          <Link to="/" className="mr-3 flex min-w-0 items-center md:hidden" aria-label="Home">
            <img src="/logo.png" alt="" className="h-8 w-auto flex-none rounded-sm" width={111} height={32} />
          </Link>
          <div className="min-w-0 flex-1">
            {canSwitchBranch ? (
              <select
                className="max-w-full rounded-lg border-0 bg-transparent py-1 pl-0 pr-6 text-sm font-semibold text-steel-800 focus:ring-2 focus:ring-brand-100"
                value={branchId ?? ''}
                onChange={(e) => setBranchId(e.target.value || null)}
                aria-label="Branch"
              >
                <option value="">All branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="block truncate text-sm font-semibold text-steel-800">{branches.find((b) => b.id === branchId)?.name ?? ''}</span>
            )}
          </div>
          {isDemo && <span className="chip mr-2 flex-none bg-accent-300 text-steel-900">Demo</span>}
          <LiveDot state={online ? live : 'offline'} />
          {canWrite && (
            <button className="btn-primary btn-sm ml-3 hidden md:inline-flex" onClick={() => setActionsOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden />
              <span>New</span>
            </button>
          )}
        </div>
        {!online && (
          <div className="flex items-center justify-center bg-amber-100 px-4 py-1.5 text-xs font-semibold text-amber-900" role="status">
            <WifiOff className="mr-2 h-4 w-4" aria-hidden />
            Offline — showing last loaded data
          </div>
        )}
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-28 pt-4 md:pb-10">
        <ErrorBoundary resetKey={loc.pathname}>
          <div key={loc.pathname} className="page">
            <Outlet />
          </div>
        </ErrorBoundary>
      </main>

      {/* Floating action (phones) */}
      {showFab && (
        <button
          className="fixed right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-brand-700 text-white shadow-lg transition-transform duration-150 active:scale-95 md:hidden"
          style={{ bottom: 'calc(76px + env(safe-area-inset-bottom, 0px))' }}
          onClick={() => setActionsOpen(true)}
          aria-label="Record"
        >
          <Plus className="h-7 w-7" />
        </button>
      )}

      {/* Bottom nav (phones) */}
      <nav className="safe-bottom fixed bottom-0 left-0 right-0 z-30 border-t border-steel-200 bg-white md:hidden" aria-label="Main">
        <div className="grid grid-cols-5">
          {MAIN_NAV.slice(0, 4).map((n) => (
            <BottomLink key={n.to} item={n} />
          ))}
          <button
            className={`flex h-16 flex-col items-center justify-center text-[11px] font-semibold ${moreOpen ? 'text-brand-700' : 'text-steel-500'}`}
            onClick={() => setMoreOpen(true)}
          >
            <Ellipsis className="h-6 w-6" aria-hidden />
            <span className="mt-0.5">More</span>
          </button>
        </div>
      </nav>

      <Modal open={actionsOpen} onClose={() => setActionsOpen(false)} title="Record">
        <div className="grid grid-cols-2 gap-2">
          {ACTIONS.map((a) => (
            <button
              key={a.to}
              className="card flex min-h-[88px] flex-col items-center justify-center p-3 text-center transition-colors duration-150 hover:bg-steel-50"
              onClick={() => {
                setActionsOpen(false);
                nav(a.to);
              }}
            >
              <a.icon className="h-6 w-6 text-brand-700" />
              <span className="mt-2 text-sm font-semibold">{a.label}</span>
            </button>
          ))}
        </div>
      </Modal>

      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title="More">
        <div className="space-y-1">
          {[MAIN_NAV[4], ...MORE_NAV.filter((n) => !n.owner || isOwner)].map((n) => (
            <button
              key={n.to}
              className="flex min-h-[48px] w-full items-center rounded-lg px-3 text-left font-semibold hover:bg-steel-50"
              onClick={() => {
                setMoreOpen(false);
                nav(n.to);
              }}
            >
              <n.icon className="mr-3 h-5 w-5 text-steel-500" />
              {n.label}
            </button>
          ))}
          <div className="my-2 border-t border-steel-100" />
          <div className="px-3 py-1 text-sm">
            <div className="truncate font-semibold">{profile?.full_name || 'User'}</div>
            <div className="truncate text-xs capitalize text-steel-500">{profile?.role}</div>
          </div>
          {isDemo && (
            <button
              className="flex min-h-[48px] w-full items-center rounded-lg px-3 text-left font-semibold hover:bg-steel-50"
              onClick={() => {
                setMoreOpen(false);
                setResetOpen(true);
              }}
            >
              <RotateCcw className="mr-3 h-5 w-5 text-steel-500" />
              Reset demo data
            </button>
          )}
          <button className="flex min-h-[48px] w-full items-center rounded-lg px-3 text-left font-semibold text-red-700 hover:bg-red-50" onClick={() => void signOut()}>
            <LogOut className="mr-3 h-5 w-5" />
            Sign out
          </button>
        </div>
      </Modal>
      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Reset demo data?"
        footer={
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-secondary" onClick={() => setResetOpen(false)}>
              Cancel
            </button>
            <button
              className="btn-danger"
              onClick={() => {
                resetDemoData();
                window.location.href = '/';
              }}
            >
              Reset
            </button>
          </div>
        }
      >
        <p className="text-sm text-steel-700">All changes on this device go back to the sample data.</p>
      </Modal>
    </div>
  );
}

function SideLink({ item }: { item: NavItem }) {
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      className={({ isActive }) =>
        `mb-0.5 flex min-h-[40px] items-center rounded-lg px-3 text-sm font-semibold transition-colors duration-150 ${
          isActive ? 'bg-brand-50 text-brand-800' : 'text-steel-700 hover:bg-steel-50'
        }`
      }
    >
      <item.icon className="mr-3 h-5 w-5 flex-none" />
      <span className="truncate">{item.label}</span>
    </NavLink>
  );
}

function BottomLink({ item }: { item: NavItem }) {
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      className={({ isActive }) =>
        `flex h-16 min-w-0 flex-col items-center justify-center text-[11px] font-semibold transition-colors duration-150 ${isActive ? 'text-brand-700' : 'text-steel-500'}`
      }
    >
      <item.icon className="h-6 w-6" />
      <span className="mt-0.5 max-w-full truncate px-1">{item.label}</span>
    </NavLink>
  );
}

function LiveDot({ state }: { state: 'connecting' | 'live' | 'offline' }) {
  const color = state === 'live' ? 'bg-green-500' : state === 'connecting' ? 'bg-amber-400' : 'bg-steel-400';
  const label = state === 'live' ? 'Live' : state === 'connecting' ? 'Connecting' : 'Offline';
  return (
    <span className="flex flex-none items-center text-xs font-semibold text-steel-500" title={label}>
      <span className={`mr-1.5 inline-block h-2 w-2 rounded-full ${color} ${state === 'live' ? 'animate-pulse-dot' : ''}`} />
      <span className="hidden sm:inline">{label}</span>
    </span>
  );
}
