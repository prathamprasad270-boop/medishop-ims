import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Eye, EyeOff, Info, Loader2, Search, X, XCircle } from 'lucide-react';

export const cx = (...c) => c.filter(Boolean).join(' ');

// ---------- Buttons ----------
const BTN = {
  primary: 'bg-brand-700 text-white hover:bg-brand-800 shadow-sm disabled:bg-brand-300',
  secondary: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 disabled:text-slate-400',
  success: 'bg-mint-600 text-white hover:bg-mint-700 shadow-sm disabled:bg-mint-200',
  danger: 'bg-red-600 text-white hover:bg-red-700 shadow-sm disabled:bg-red-300',
  ghost: 'text-slate-600 hover:bg-slate-100 disabled:text-slate-300',
  soft: 'bg-brand-50 text-brand-700 hover:bg-brand-100',
};
export function Button({ variant = 'primary', size = 'md', icon: Icon, loading, className, children, ...props }) {
  const sz = size === 'sm' ? 'h-8 px-3 text-xs gap-1.5' : size === 'lg' ? 'h-11 px-5 text-sm gap-2' : 'h-9 px-4 text-sm gap-2';
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || loading}
      className={cx('inline-flex items-center justify-center rounded-lg font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed whitespace-nowrap', BTN[variant], sz, className)}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : Icon ? <Icon className="size-4 shrink-0" /> : null}
      {children}
    </button>
  );
}
export function IconButton({ icon: Icon, label, className, ...props }) {
  return (
    <button type="button" title={label} aria-label={label} {...props}
      className={cx('inline-flex size-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40', className)}>
      <Icon className="size-4" />
    </button>
  );
}

// ---------- Layout bits ----------
export function Card({ className, children, ...p }) {
  return <div className={cx('card', className)} {...p}>{children}</div>;
}
export function CardHeader({ title, subtitle, action, icon: Icon }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
      <div className="flex min-w-0 items-center gap-2.5">
        {Icon && <span className="flex size-8 items-center justify-center rounded-lg bg-brand-50 text-brand-700"><Icon className="size-4" /></span>}
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-slate-800">{title}</h3>
          {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="shrink-0 whitespace-nowrap">{action}</div>}
    </div>
  );
}
export function PageHeader({ title, subtitle, actions, icon: Icon }) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex items-center gap-3">
        {Icon && <span className="hidden size-10 items-center justify-center rounded-xl bg-brand-700 text-white shadow-sm sm:flex"><Icon className="size-5" /></span>}
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">{title}</h1>
          {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const TONES = {
  slate: 'bg-slate-100 text-slate-700 ring-slate-200',
  blue: 'bg-brand-50 text-brand-700 ring-brand-200',
  green: 'bg-mint-50 text-mint-700 ring-mint-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  red: 'bg-red-50 text-red-700 ring-red-200',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200',
};
export function Badge({ tone = 'slate', icon: Icon, children, className }) {
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset', TONES[tone], className)}>
      {Icon && <Icon className="size-3" />}{children}
    </span>
  );
}
export function StockBadge({ status, qty }) {
  if (status === 'out') return <Badge tone="red" icon={XCircle}>Out of stock</Badge>;
  if (status === 'low') return <Badge tone="amber" icon={AlertTriangle}>Low{qty !== undefined ? ` · ${qty}` : ''}</Badge>;
  return <Badge tone="green" icon={CheckCircle2}>In stock</Badge>;
}
export function ExpiryBadge({ days }) {
  if (days === null || days === undefined) return null;
  if (days <= 0) return <Badge tone="red" icon={XCircle}>Expired</Badge>;
  if (days <= 30) return <Badge tone="red" icon={AlertTriangle}>{days}d left</Badge>;
  if (days <= 90) return <Badge tone="amber" icon={AlertTriangle}>{days}d left</Badge>;
  return <Badge tone="green">{days}d left</Badge>;
}
export function ScheduleBadge({ schedule }) {
  if (!schedule || schedule === 'OTC') return <Badge tone="slate">OTC</Badge>;
  return <Badge tone={schedule === 'H1' || schedule === 'X' ? 'red' : 'violet'}>Sch {schedule}</Badge>;
}

export function Spinner({ className }) {
  return <Loader2 className={cx('size-5 animate-spin text-brand-600', className)} />;
}
export function Loading({ label = 'Loading…' }) {
  return <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500"><Spinner />{label}</div>;
}
export function EmptyState({ icon: Icon = Info, title, children, action }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <span className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400"><Icon className="size-6" /></span>
      <p className="text-sm font-semibold text-slate-700">{title}</p>
      {children && <p className="mt-1 max-w-sm text-sm text-slate-500">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
export function ErrorState({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="m-4 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
      <XCircle className="mt-0.5 size-4 shrink-0" />
      <div className="flex-1">{error.status === 403 ? 'You do not have permission to view this.' : error.message}</div>
      {onRetry && error.status !== 403 && <Button size="sm" variant="secondary" onClick={onRetry}>Retry</Button>}
    </div>
  );
}
export function Alert({ tone = 'amber', icon: Icon = AlertTriangle, children, className }) {
  const t = { amber: 'border-amber-200 bg-amber-50 text-amber-900', red: 'border-red-200 bg-red-50 text-red-800', blue: 'border-brand-200 bg-brand-50 text-brand-900', green: 'border-mint-200 bg-mint-50 text-mint-800' }[tone];
  return <div className={cx('flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm', t, className)}><Icon className="mt-0.5 size-4 shrink-0" /><div className="flex-1">{children}</div></div>;
}

export function StatCard({ label, value, sub, icon: Icon, tone = 'blue', onClick, footer }) {
  const tones = {
    blue: 'bg-brand-50 text-brand-700', green: 'bg-mint-50 text-mint-700', amber: 'bg-amber-50 text-amber-700',
    red: 'bg-red-50 text-red-700', violet: 'bg-violet-50 text-violet-700', slate: 'bg-slate-100 text-slate-600',
  };
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp onClick={onClick} className={cx('card flex w-full flex-col p-4 text-left', onClick && 'transition hover:border-brand-300 hover:shadow-md')}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
        {Icon && <span className={cx('flex size-9 shrink-0 items-center justify-center rounded-xl', tones[tone])}><Icon className="size-[18px]" /></span>}
      </div>
      <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-slate-900">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
      {footer}
    </Comp>
  );
}

// ---------- Forms ----------
export function Field({ label, error, hint, required, className, children }) {
  return (
    <label className={cx('block', className)}>
      {label && <span className="label">{label}{required && <span className="text-red-500"> *</span>}</span>}
      {children}
      {error ? <span className="mt-1 block text-xs text-red-600">{error}</span> : hint ? <span className="mt-1 block text-xs text-slate-400">{hint}</span> : null}
    </label>
  );
}
export const Input = ({ invalid, className, ...p }) => <input {...p} className={cx('input', invalid && 'input-invalid', className)} />;
export function PasswordInput({ className, ...props }) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <div className="relative">
      <Input {...props} type={visible ? 'text' : 'password'} className={cx('pr-10', className)} />
      <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible}
        onClick={() => setVisible((v) => !v)}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-400 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-brand-500">
        <Icon className="size-4" />
      </button>
    </div>
  );
}
export const Select = ({ invalid, className, children, ...p }) => <select {...p} className={cx('input pr-8', invalid && 'input-invalid', className)}>{children}</select>;
export const Textarea = ({ className, ...p }) => <textarea rows={3} {...p} className={cx('input', className)} />;
export function Checkbox({ label, checked, onChange, disabled, description }) {
  return (
    <label className={cx('flex cursor-pointer items-start gap-2.5 text-sm', disabled && 'cursor-not-allowed opacity-60')}>
      <input type="checkbox" className="mt-0.5 size-4 rounded border-slate-300 accent-brand-700" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span><span className="font-medium text-slate-700">{label}</span>{description && <span className="block text-xs text-slate-500">{description}</span>}</span>
    </label>
  );
}
export function SearchInput({ value, onChange, placeholder = 'Search…', className, autoFocus }) {
  return (
    <div className={cx('relative', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
      <input className="input pl-9" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} />
    </div>
  );
}

/** Small form-state helper that understands server-side field errors. */
export function useForm(initial) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const set = useCallback((k, v) => {
    setValues((s) => ({ ...s, [k]: v }));
    setErrors((e) => (e[k] ? { ...e, [k]: undefined } : e));
  }, []);
  const bind = (k) => ({ value: values[k] ?? '', onChange: (e) => set(k, e.target.value), invalid: !!errors[k] });
  async function submit(fn) {
    setSubmitting(true);
    setErrors({});
    try {
      return await fn(values);
    } catch (e) {
      const fields = e.details?.fields || {};
      setErrors({ ...fields, _form: Object.keys(fields).length ? null : e.message });
      throw e;
    } finally {
      setSubmitting(false);
    }
  }
  return { values, setValues, set, bind, errors, setErrors, submitting, submit };
}

// ---------- Modal ----------
export function Modal({ open, onClose, title, subtitle, size = 'md', children, footer }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    setTimeout(() => ref.current?.querySelector('input,select,textarea,button')?.focus(), 30);
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open) return null;
  const w = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' }[size];
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 backdrop-blur-[1px] sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={cx('flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl', w)}>
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
          </div>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 rounded-b-2xl">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

// ---------- Confirm dialog (promise based) ----------
const ConfirmCtx = createContext(null);
export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);
  const [text, setText] = useState('');
  const confirm = useCallback((opts) => new Promise((resolve) => { setText(''); setState({ ...opts, resolve }); }), []);
  const close = (v) => { state?.resolve(v); setState(null); };
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <Modal open={!!state} onClose={() => close(false)} title={state?.title} size="sm"
        footer={<>
          <Button variant="secondary" onClick={() => close(false)}>Cancel</Button>
          <Button variant={state?.danger ? 'danger' : 'primary'} disabled={state?.input && state?.inputRequired && !text.trim()}
            onClick={() => close(state?.input ? text.trim() || true : true)}>{state?.confirmLabel || 'Confirm'}</Button>
        </>}>
        <div className="space-y-3 text-sm text-slate-600">
          <p>{state?.message}</p>
          {state?.input && <Field label={state.input}><Input value={text} onChange={(e) => setText(e.target.value)} /></Field>}
        </div>
      </Modal>
    </ConfirmCtx.Provider>
  );
}
export const useConfirm = () => useContext(ConfirmCtx);

// ---------- Toasts ----------
const ToastCtx = createContext(null);
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((message, tone = 'success') => {
    const id = Math.random().toString(36).slice(2);
    setItems((s) => [...s, { id, message, tone }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), tone === 'error' ? 6000 : 3500);
  }, []);
  const api = { success: (m) => push(m, 'success'), error: (m) => push(m, 'error'), info: (m) => push(m, 'info') };
  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div className="no-print pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(92vw,380px)] flex-col gap-2">
        {items.map((t) => (
          <div key={t.id} role="status" className={cx('pointer-events-auto flex items-start gap-2.5 rounded-xl border bg-white px-4 py-3 text-sm shadow-lg',
            t.tone === 'error' ? 'border-red-200' : t.tone === 'info' ? 'border-brand-200' : 'border-mint-200')}>
            {t.tone === 'error' ? <XCircle className="mt-0.5 size-4 text-red-600" /> : t.tone === 'info' ? <Info className="mt-0.5 size-4 text-brand-600" /> : <CheckCircle2 className="mt-0.5 size-4 text-mint-600" />}
            <span className="flex-1 text-slate-700">{t.message}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

// ---------- Tabs ----------
export function Tabs({ tabs, value, onChange, className }) {
  return (
    <div className={cx('flex max-w-full gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1', className)} role="tablist">
      {tabs.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} onClick={() => onChange(t.key)} type="button"
          className={cx('flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition',
            value === t.key ? 'bg-white text-brand-800 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>
          {t.icon && <t.icon className="size-4" />}{t.label}
          {t.count !== undefined && <span className={cx('rounded-full px-1.5 text-xs', value === t.key ? 'bg-brand-100 text-brand-800' : 'bg-slate-200 text-slate-600')}>{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------- Table ----------
/**
 * columns: [{ key, label, render?(row), align?, sortKey?, className?, hideOn? ('sm'|'md'|'lg') }]
 */
export function Table({ columns, rows, sort, onSort, onRowClick, empty, rowKey = 'id', rowClassName, dense }) {
  const hide = { sm: 'hidden sm:table-cell', md: 'hidden md:table-cell', lg: 'hidden lg:table-cell', xl: 'hidden xl:table-cell' };
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-full border-collapse">
        <thead className="border-b border-slate-200 bg-slate-50/70">
          <tr>
            {columns.map((c) => {
              const sortable = c.sortKey && onSort;
              const active = sort?.key === c.sortKey;
              return (
                <th key={c.key} className={cx('th', c.align === 'right' && 'text-right', hide[c.hideOn], c.thClassName)}>
                  {sortable ? (
                    <button type="button" className={cx('inline-flex items-center gap-1 uppercase hover:text-slate-800', active && 'text-brand-700')}
                      onClick={() => onSort({ key: c.sortKey, dir: active && sort.dir === 'asc' ? 'desc' : 'asc' })}>
                      {c.label}{active ? (sort.dir === 'asc' ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />) : <ChevronDown className="size-3.5 opacity-30" />}
                    </button>
                  ) : c.label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r, i) => (
            <tr key={r[rowKey] ?? i} onClick={onRowClick ? () => onRowClick(r) : undefined}
              className={cx(onRowClick && 'cursor-pointer hover:bg-brand-50/40', rowClassName?.(r))}>
              {columns.map((c) => (
                <td key={c.key} className={cx('td', dense && 'py-2', c.align === 'right' && 'text-right tabular-nums', hide[c.hideOn], c.className)}>
                  {c.render ? c.render(r) : r[c.key] ?? '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && (empty || <EmptyState title="Nothing to show" />)}
    </div>
  );
}

export function Pagination({ page, pageSize, total, onChange }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return total ? <div className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">{total} record{total === 1 ? '' : 's'}</div> : null;
  return (
    <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">
      <span>{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}</span>
      <div className="flex items-center gap-1">
        <IconButton icon={ChevronLeft} label="Previous page" disabled={page <= 1} onClick={() => onChange(page - 1)} />
        <span className="px-2 font-medium text-slate-700">{page} / {pages}</span>
        <IconButton icon={ChevronRight} label="Next page" disabled={page >= pages} onClick={() => onChange(page + 1)} />
      </div>
    </div>
  );
}

export function KeyValue({ items, cols = 2 }) {
  return (
    <dl className={cx('grid gap-x-6 gap-y-3', cols === 3 ? 'sm:grid-cols-3' : cols === 4 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-2')}>
      {items.filter(Boolean).map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs font-medium text-slate-500">{k}</dt>
          <dd className="mt-0.5 break-words text-sm text-slate-800">{v === null || v === undefined || v === '' ? '—' : v}</dd>
        </div>
      ))}
    </dl>
  );
}
