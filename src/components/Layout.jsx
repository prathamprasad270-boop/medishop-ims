import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Pill, Boxes, CalendarClock, ReceiptIndianRupee, Truck, Building2, BarChart3, Users, Settings, LogOut,
  Menu, X, Bell, Search, ChevronDown, KeyRound, FlaskConical, Package, CheckCheck, AlertTriangle, XCircle, Info, Wifi, WifiOff,
} from 'lucide-react';
import { useAuth, useFetch, useDebounced, useLive } from '../lib/app-state.jsx';
import { api } from '../lib/api.js';
import { relTime, ROLE_LABELS } from '../lib/format.js';
import { cx, Modal, Button, Field, Input, useForm, useToast, Alert } from './ui.jsx';

export const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, perms: null, end: true },
  { to: '/medicines', label: 'Medicine Inventory', icon: Pill, perms: ['inventory.view'] },
  { to: '/stock', label: 'Stock Management', icon: Boxes, perms: ['stock.view'] },
  { to: '/expiry', label: 'Expiry Management', icon: CalendarClock, perms: ['expiry.view'] },
  { to: '/sales', label: 'Sales & Billing', icon: ReceiptIndianRupee, perms: ['sales.create', 'sales.view'] },
  { to: '/purchases', label: 'Purchase Management', icon: Truck, perms: ['purchases.view'] },
  { to: '/suppliers', label: 'Suppliers', icon: Building2, perms: ['suppliers.view'] },
  { to: '/reports', label: 'Reports & Analytics', icon: BarChart3, perms: ['reports.view', 'reports.financial'] },
  { to: '/users', label: 'User Management', icon: Users, perms: ['users.manage'] },
  { to: '/settings', label: 'Settings', icon: Settings, perms: ['settings.manage', 'audit.view', 'backup.manage'] },
];

function Sidebar({ open, onClose }) {
  const { can, logout, app } = useAuth();
  return (
    <>
      <div className={cx('fixed inset-0 z-30 bg-slate-900/40 lg:hidden', open ? 'block' : 'hidden')} onClick={onClose} />
      <aside className={cx('no-print fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-brand-900 text-brand-100 transition-transform lg:translate-x-0', open ? 'translate-x-0' : '-translate-x-full')}>
        <div className="flex h-16 items-center gap-3 px-5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
            <svg viewBox="0 0 32 32" className="size-6"><path d="M13 6h6v7h7v6h-7v7h-6v-7H6v-6h7z" fill="#fff" /><circle cx="24.5" cy="24.5" r="4.5" fill="#34d399" /></svg>
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold leading-tight text-white">MediShop IMS</p>
            <p className="truncate text-[11px] text-brand-200/80">{app?.shopName}</p>
          </div>
          <button className="ml-auto rounded-lg p-1 text-brand-200 hover:bg-white/10 lg:hidden" onClick={onClose} aria-label="Close menu"><X className="size-5" /></button>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-2" aria-label="Main">
          {NAV.filter((n) => !n.perms || can(...n.perms)).map((n, i) => (
            <NavLink key={n.to} to={n.to} end={n.end} onClick={onClose}
              className={({ isActive }) => cx('group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
                isActive ? 'bg-white text-brand-800 shadow-sm' : 'text-brand-100/90 hover:bg-white/10 hover:text-white')}>
              {({ isActive }) => (<>
                <n.icon className={cx('size-[18px] shrink-0', isActive ? 'text-mint-600' : 'text-brand-200/80 group-hover:text-white')} />
                <span className="flex-1">{n.label}</span>
                <span className={cx('text-[10px] tabular-nums', isActive ? 'text-brand-400' : 'text-brand-300/50')}>{i + 1}</span>
              </>)}
            </NavLink>
          ))}
          <button onClick={logout} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-brand-100/90 hover:bg-white/10 hover:text-white">
            <LogOut className="size-[18px] text-brand-200/80" /><span className="flex-1 text-left">Logout</span>
            <span className="text-[10px] text-brand-300/50">11</span>
          </button>
        </nav>
        <div className="m-3 rounded-xl bg-white/5 p-3 text-[11px] leading-relaxed text-brand-200/80 ring-1 ring-white/10">
          {app?.mode === 'demo'
            ? <><b className="text-amber-300">Demo mode.</b> All records are fictional sample data stored in a separate demo database.</>
            : <><b className="text-mint-200">Live mode.</b> Real pharmacy records. Backups run automatically.</>}
        </div>
      </aside>
    </>
  );
}

function GlobalSearch() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const dq = useDebounced(q, 200);
  const nav = useNavigate();
  const box = useRef(null);
  const { data } = useFetch('/search', { q: dq }, { enabled: dq.trim().length >= 2 });
  const items = dq.trim().length >= 2 && data ? [
    ...data.medicines.map((m) => ({ key: `m${m.id}`, group: 'Medicines', title: m.name, sub: `${m.code}${m.generic_name ? ' · ' + m.generic_name : ''} · ${m.available} in stock${m.is_active ? '' : ' · inactive'}`, to: `/medicines/${m.id}`, icon: Pill })),
    ...data.batches.map((b) => ({ key: `b${b.id}`, group: 'Batches', title: `Batch ${b.batch_no}`, sub: `${b.medicine_name} · exp ${b.expiry_date} · qty ${b.quantity}`, to: `/medicines/${b.medicine_id}`, icon: Package })),
    ...data.suppliers.map((s) => ({ key: `s${s.id}`, group: 'Suppliers', title: s.name, sub: `${s.code}${s.phone ? ' · ' + s.phone : ''}`, to: `/suppliers/${s.id}`, icon: Building2 })),
  ] : [];

  useEffect(() => {
    const onDoc = (e) => !box.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'k') { e.preventDefault(); box.current?.querySelector('input')?.focus(); } };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, []);
  useEffect(() => setActive(0), [dq]);

  const go = (it) => { nav(it.to); setOpen(false); setQ(''); };
  return (
    <div ref={box} className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
      <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          if (e.key === 'Enter' && items[active]) go(items[active]);
          if (e.key === 'Escape') setOpen(false);
        }}
        placeholder="Search medicines, generics, IDs, batches, suppliers…"
        aria-label="Global search"
        className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-14 text-sm placeholder:text-slate-400 focus:border-brand-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100" />
      <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-slate-200 bg-white px-1.5 text-[10px] font-semibold text-slate-400 sm:block">Ctrl K</kbd>
      {open && dq.trim().length >= 2 && (
        <div className="absolute left-0 right-0 top-12 z-50 max-h-[70vh] overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-xl">
          {!items.length && <p className="px-4 py-6 text-center text-sm text-slate-500">No matches for “{dq}”</p>}
          {items.map((it, i) => (
            <div key={it.key}>
              {(i === 0 || items[i - 1].group !== it.group) && <p className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{it.group}</p>}
              <button onMouseEnter={() => setActive(i)} onClick={() => go(it)} className={cx('flex w-full items-center gap-3 px-4 py-2 text-left', i === active && 'bg-brand-50')}>
                <it.icon className="size-4 shrink-0 text-brand-600" />
                <span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-800">{it.title}</span><span className="block truncate text-xs text-slate-500">{it.sub}</span></span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export const SEVERITY_ICON = { critical: XCircle, warning: AlertTriangle, info: Info };
export const SEVERITY_TONE = { critical: 'text-red-600 bg-red-50', warning: 'text-amber-700 bg-amber-50', info: 'text-brand-700 bg-brand-50' };

function NotificationBell() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const nav = useNavigate();
  const { data, reload } = useFetch('/notifications', { filter: 'open' }, { topics: ['notifications', 'inventory', 'purchases'] });
  useEffect(() => {
    const onDoc = (e) => !ref.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  const unread = data?.counts?.unread || 0;
  const openItem = async (n) => {
    setOpen(false);
    if (!n.is_read) await api(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {});
    if (n.link) nav(n.link);
    reload();
  };
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-label={`Notifications (${unread} unread)`}
        className="relative flex size-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-800">
        <Bell className="size-5" />
        {unread > 0 && <span className="absolute right-1.5 top-1.5 flex min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white ring-2 ring-white">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-50 w-[min(92vw,380px)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold">Notifications</p>
            <button className="flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline" onClick={async () => { await api('/notifications/read-all', { method: 'POST' }); reload(); }}>
              <CheckCheck className="size-3.5" />Mark all read
            </button>
          </div>
          <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
            {(data?.rows || []).slice(0, 12).map((n) => {
              const Icon = SEVERITY_ICON[n.severity];
              return (
                <button key={n.id} onClick={() => openItem(n)} className={cx('flex w-full gap-3 px-4 py-3 text-left hover:bg-slate-50', !n.is_read && 'bg-brand-50/40')}>
                  <span className={cx('flex size-8 shrink-0 items-center justify-center rounded-lg', SEVERITY_TONE[n.severity])}><Icon className="size-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-semibold text-slate-800">{n.title}</span><span className="shrink-0 text-[11px] text-slate-400">{relTime(n.created_at)}</span></span>
                    <span className="line-clamp-2 text-xs text-slate-600">{n.message}</span>
                  </span>
                </button>
              );
            })}
            {!data?.rows?.length && <p className="px-4 py-8 text-center text-sm text-slate-500">You're all caught up.</p>}
          </div>
          <Link to="/notifications" onClick={() => setOpen(false)} className="block border-t border-slate-100 py-2.5 text-center text-xs font-semibold text-brand-700 hover:bg-slate-50">
            Open notification center
          </Link>
        </div>
      )}
    </div>
  );
}

export function ChangePasswordModal({ open, onClose, forced }) {
  const f = useForm({ current_password: '', new_password: '', confirm: '' });
  const toast = useToast();
  const { refresh } = useAuth();
  const save = () => f.submit(async (v) => {
    if (v.new_password !== v.confirm) { const e = new Error('Passwords do not match'); e.details = { fields: { confirm: 'Passwords do not match' } }; throw e; }
    await api('/auth/change-password', { method: 'POST', body: { current_password: v.current_password, new_password: v.new_password } });
    toast.success('Password changed');
    await refresh();
    onClose();
  }).catch(() => {});
  return (
    <Modal open={open} onClose={forced ? undefined : onClose} title={forced ? 'Set a new password' : 'Change password'} size="sm"
      subtitle={forced ? 'For security, please replace the temporary password before continuing.' : undefined}
      footer={<>{!forced && <Button variant="secondary" onClick={onClose}>Cancel</Button>}<Button onClick={save} loading={f.submitting}>Save password</Button></>}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
        {f.errors._form && <Alert tone="red">{f.errors._form}</Alert>}
        <Field label="Current password" error={f.errors.current_password}><Input type="password" autoComplete="current-password" {...f.bind('current_password')} /></Field>
        <Field label="New password" error={f.errors.new_password} hint="At least 8 characters, with a letter and a number"><Input type="password" autoComplete="new-password" {...f.bind('new_password')} /></Field>
        <Field label="Confirm new password" error={f.errors.confirm}><Input type="password" autoComplete="new-password" {...f.bind('confirm')} /></Field>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const onDoc = (e) => !ref.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  const initials = user.name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 rounded-xl py-1 pl-1 pr-2 hover:bg-slate-100">
        <span className="flex size-8 items-center justify-center rounded-lg bg-mint-100 text-xs font-bold text-mint-700">{initials}</span>
        <span className="hidden text-left md:block"><span className="block text-sm font-semibold leading-tight text-slate-800">{user.name}</span><span className="block text-[11px] text-slate-500">{ROLE_LABELS[user.role]}</span></span>
        <ChevronDown className="hidden size-4 text-slate-400 md:block" />
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-50 w-56 rounded-xl border border-slate-200 bg-white py-1 shadow-xl">
          <div className="border-b border-slate-100 px-4 py-2.5"><p className="truncate text-sm font-semibold">{user.name}</p><p className="truncate text-xs text-slate-500">{user.email}</p></div>
          <button onClick={() => { setPw(true); setOpen(false); }} className="flex w-full items-center gap-2 px-4 py-2 text-sm hover:bg-slate-50"><KeyRound className="size-4 text-slate-400" />Change password</button>
          <button onClick={logout} className="flex w-full items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-red-50"><LogOut className="size-4" />Log out</button>
        </div>
      )}
      <ChangePasswordModal open={pw} onClose={() => setPw(false)} />
    </div>
  );
}

export default function Layout() {
  const [open, setOpen] = useState(false);
  const { app, user } = useAuth();
  const live = useLive();
  const loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  return (
    <div className="min-h-screen">
      <Sidebar open={open} onClose={() => setOpen(false)} />
      <div className="lg:pl-64">
        {app?.mode === 'demo' && (
          <div className="no-print flex items-center justify-center gap-2 bg-amber-100 px-4 py-1.5 text-center text-xs font-medium text-amber-900">
            <FlaskConical className="size-3.5" />DEMO DATA — fictional sample records, kept separate from real pharmacy data. Set DATA_MODE=live to start using real records.
          </div>
        )}
        <header className="no-print sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6">
          <button className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="size-5" /></button>
          <GlobalSearch />
          <div className="ml-auto flex items-center gap-1">
            <span title={live?.connected ? 'Live updates connected' : 'Live updates reconnecting…'} className={cx('hidden items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium sm:flex', live?.connected ? 'bg-mint-50 text-mint-700' : 'bg-slate-100 text-slate-500')}>
              {live?.connected ? <Wifi className="size-3" /> : <WifiOff className="size-3" />}{live?.connected ? 'Live' : 'Offline'}
            </span>
            <NotificationBell />
            <UserMenu />
          </div>
        </header>
        <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
          <Outlet />
        </main>
      </div>
      <ChangePasswordModal open={!!user?.must_change_password} forced onClose={() => {}} />
    </div>
  );
}
