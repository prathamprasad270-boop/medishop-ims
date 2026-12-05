import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarClock, XCircle, FileDown, FileSpreadsheet, Trash2, Settings2, ShieldCheck } from 'lucide-react';
import { useAuth, useFetch, useDebounced } from '../lib/app-state.jsx';
import { download } from '../lib/api.js';
import { int, money, money0, date, dateTime } from '../lib/format.js';
import { PageHeader, Card, CardHeader, Button, Tabs, SearchInput, Table, Pagination, ExpiryBadge, Badge, Loading, ErrorState, useToast, cx, Alert, EmptyState } from '../components/ui.jsx';
import { WriteOffModal } from './stock-modals.jsx';

export default function Expiry() {
  const { can } = useAuth();
  const toast = useToast();
  const [params] = useSearchParams();
  const { data: sum, error: sumErr } = useFetch('/expiry/summary', null, { topics: ['inventory', 'settings'] });
  const [tab, setTab] = useState(params.get('tab') || null);
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [wo, setWo] = useState(null);
  const [woPage, setWoPage] = useState(1);
  const current = tab || (sum ? String(sum.windows[0]) : null);
  const isLog = current === 'log';
  const { data: rows, loading, error } = useFetch('/expiry/batches', { bucket: current, q: dq }, { topics: ['inventory'], enabled: !!current && !isLog });
  const { data: log } = useFetch('/expiry/writeoffs', { page: woPage }, { topics: ['inventory'], enabled: isLog });

  if (sumErr) return <ErrorState error={sumErr} />;
  if (!sum) return <Loading />;
  const exp = (format) => download('/reports/expiry', { format, from: new Date().toISOString().slice(0, 10), to: new Date(Date.now() + Math.max(...sum.windows) * 864e5).toISOString().slice(0, 10) }).catch((e) => toast.error(e.message));

  // Cumulative counts for the tabs (within N days includes the shorter windows)
  let acc = { batches: 0, units: 0, value: 0 };
  const cumulative = sum.buckets.map((b) => { acc = { batches: acc.batches + b.batches, units: acc.units + b.units, value: acc.value + Number(b.value) }; return { ...b, ...acc }; });

  return (
    <div className="space-y-5">
      <PageHeader title="Expiry Management" subtitle="Batch-wise expiry tracking. Expired batches are automatically excluded from billing." icon={CalendarClock}
        actions={<>
          <Button variant="secondary" icon={FileDown} onClick={() => exp('pdf')}>Expiry report PDF</Button>
          <Button variant="secondary" icon={FileSpreadsheet} onClick={() => exp('xlsx')}>Excel</Button>
          {can('settings.manage') && <Link to="/settings?tab=alerts"><Button variant="ghost" icon={Settings2}>Configure periods</Button></Link>}
        </>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cumulative.map((b, i) => (
          <button key={b.key} onClick={() => setTab(b.key)} className={cx('card p-4 text-left transition hover:shadow-md', current === b.key && 'ring-2 ring-brand-500')}>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Expiring within {b.to} days</p>
            <p className={cx('mt-1 text-2xl font-bold tabular-nums', i === 0 ? 'text-red-600' : 'text-amber-600')}>{int(b.batches)} <span className="text-sm font-medium text-slate-500">batches</span></p>
            <p className="text-xs text-slate-500">{int(b.units)} units · {money0(b.value)} at cost</p>
          </button>
        ))}
        <button onClick={() => setTab('expired')} className={cx('card border-red-200 bg-red-50/50 p-4 text-left transition hover:shadow-md', current === 'expired' && 'ring-2 ring-red-500')}>
          <p className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-red-700"><XCircle className="size-3.5" />Already expired</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-red-700">{int(sum.expired.batches)} <span className="text-sm font-medium text-red-600/70">batches</span></p>
          <p className="text-xs text-red-700/80">{int(sum.expired.units)} units · {money0(sum.expired.value)} — blocked from sale</p>
        </button>
      </div>

      {sum.expired.units > 0 && can('expiry.writeoff') && current !== 'expired' && (
        <Alert tone="red">{sum.expired.units} expired unit(s) are still on the shelf. They cannot be billed — record them as expired to remove them from stock. <button className="font-semibold underline" onClick={() => setTab('expired')}>Review expired batches</button></Alert>
      )}

      <Tabs value={current} onChange={setTab} className="inline-flex"
        tabs={[...sum.windows.map((w) => ({ key: String(w), label: `≤ ${w} days` })), { key: 'expired', label: 'Expired', count: sum.expired.batches }, { key: 'log', label: 'Write-off register' }]} />

      {isLog ? (
        <Card>
          <CardHeader title="Expired & damaged stock register" subtitle="Every unit removed from stock as expired or damaged" icon={Trash2} />
          {!log ? <Loading /> : <>
            <Table rows={log.rows} dense columns={[
              { key: 'd', label: 'Date', render: (r) => <span className="whitespace-nowrap text-xs">{dateTime(r.created_at)}</span> },
              { key: 'm', label: 'Medicine', render: (r) => <Link to={`/medicines/${r.medicine_id}`} className="link">{r.medicine_name}</Link> },
              { key: 'b', label: 'Batch', render: (r) => <span className="font-mono text-xs">{r.batch_no}</span> },
              { key: 'e', label: 'Expiry', hideOn: 'sm', render: (r) => date(r.expiry_date) },
              { key: 't', label: 'Type', render: (r) => <Badge tone={r.type === 'expired' ? 'red' : 'amber'}>{r.type === 'expired' ? 'Expired' : 'Damaged'}</Badge> },
              { key: 'q', label: 'Qty', align: 'right', render: (r) => r.quantity },
              { key: 'v', label: 'Loss', align: 'right', hideOn: 'sm', render: (r) => money(r.value) },
              { key: 'r', label: 'Note', hideOn: 'lg', render: (r) => <span className="text-xs text-slate-600">{r.reason}</span> },
              { key: 'u', label: 'By', hideOn: 'md', render: (r) => <span className="text-xs">{r.user_name}</span> },
            ]} empty={<EmptyState icon={ShieldCheck} title="No write-offs recorded yet" />} />
            <Pagination page={log.page} pageSize={log.pageSize} total={log.total} onChange={setWoPage} />
          </>}
        </Card>
      ) : (
        <Card>
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm font-semibold text-slate-700">{current === 'expired' ? 'Expired batches still in stock' : `Batches expiring within ${current} days`}</p>
            <SearchInput value={q} onChange={setQ} placeholder="Filter by medicine or batch" className="sm:w-72" />
          </div>
          <ErrorState error={error} />
          {loading && !rows ? <Loading /> : rows && (
            <Table rows={rows} rowClassName={(r) => cx(r.days_left <= 0 && 'bg-red-50/40')}
              empty={<EmptyState icon={ShieldCheck} title={current === 'expired' ? 'No expired stock on hand' : 'Nothing expiring in this period'} />}
              columns={[
                { key: 'm', label: 'Medicine', render: (r) => <div><Link to={`/medicines/${r.medicine_id}`} className="link">{r.medicine_name}</Link><p className="text-xs text-slate-500">{r.medicine_code} · {r.category}</p></div> },
                { key: 'b', label: 'Batch', render: (r) => <span className="font-mono text-xs font-semibold">{r.batch_no}</span> },
                { key: 'e', label: 'Expiry', render: (r) => <span className="whitespace-nowrap">{date(r.expiry_date)}</span> },
                { key: 'd', label: 'Status', render: (r) => <ExpiryBadge days={r.days_left} /> },
                { key: 'q', label: 'Qty', align: 'right', render: (r) => <span className="font-semibold">{r.quantity}</span> },
                { key: 'v', label: 'Value', align: 'right', hideOn: 'sm', render: (r) => money(r.value) },
                { key: 'l', label: 'Location', hideOn: 'lg', render: (r) => <span className="text-xs">{r.storage_location || '—'}</span> },
                { key: 's', label: 'Supplier', hideOn: 'xl', render: (r) => <span className="text-xs">{r.supplier_name || '—'}</span> },
                { key: 'a', label: '', align: 'right', render: (r) => can('expiry.writeoff') && <Button size="sm" variant={r.days_left <= 0 ? 'danger' : 'secondary'} onClick={() => setWo({ ...r })}>{r.days_left <= 0 ? 'Record expired' : 'Damaged'}</Button> },
              ]} />
          )}
        </Card>
      )}
      <WriteOffModal open={!!wo} onClose={() => setWo(null)} batch={wo} />
    </div>
  );
}
