import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Boxes, SlidersHorizontal, FileDown, FileSpreadsheet, AlertTriangle, XCircle, IndianRupee, Package, History, Layers } from 'lucide-react';
import { useAuth, useFetch, useDebounced } from '../lib/app-state.jsx';
import { download } from '../lib/api.js';
import { int, money0, money, date, dateTime, MOVEMENT_LABELS } from '../lib/format.js';
import { PageHeader, Card, Button, Tabs, SearchInput, Select, Input, Table, Pagination, StockBadge, Badge, StatCard, Loading, ErrorState, useToast, cx, Alert } from '../components/ui.jsx';
import { AdjustStockModal } from './stock-modals.jsx';

function Levels({ initial }) {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [stock, setStock] = useState(initial || '');
  const [sort, setSort] = useState({ key: 'quantity', dir: 'asc' });
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [dq, stock, sort]);
  const { data, error, loading, reload } = useFetch('/medicines', { q: dq, stock, sort: sort.key, dir: sort.dir, page, pageSize: 25 }, { topics: ['inventory'] });
  return (
    <Card>
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center">
        <SearchInput value={q} onChange={setQ} placeholder="Search medicine, ID or batch…" className="sm:max-w-sm sm:flex-1" />
        <Tabs value={stock} onChange={setStock} tabs={[{ key: '', label: 'All' }, { key: 'attention', label: 'Needs reorder' }, { key: 'low', label: 'Low' }, { key: 'out', label: 'Out of stock' }, { key: 'ok', label: 'Healthy' }]} />
      </div>
      <ErrorState error={error} onRetry={reload} />
      {loading && !data ? <Loading /> : data && <>
        <Table rows={data.rows} sort={sort} onSort={setSort} onRowClick={(m) => nav(`/medicines/${m.id}`)}
          rowClassName={(m) => cx(m.stock_status === 'out' && 'bg-red-50/40')}
          columns={[
            { key: 'name', label: 'Medicine', sortKey: 'name', render: (m) => <div><p className="font-semibold text-slate-800">{m.name}</p><p className="text-xs text-slate-500">{m.code} · {m.category}</p></div> },
            {
              key: 'level', label: 'Stock level', sortKey: 'quantity', render: (m) => {
                const pct = Math.min(100, (m.available / Math.max(1, m.min_stock * 3)) * 100);
                return (
                  <div className="min-w-[160px]">
                    <div className="flex justify-between text-xs"><span className="font-semibold text-slate-800">{int(m.available)} units</span><span className="text-slate-400">min {m.min_stock}</span></div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div className={cx('h-full rounded-full', m.stock_status === 'out' ? 'bg-red-500' : m.stock_status === 'low' ? 'bg-amber-400' : 'bg-mint-500')} style={{ width: `${Math.max(pct, m.available ? 3 : 0)}%` }} />
                    </div>
                  </div>
                );
              },
            },
            { key: 'status', label: 'Status', render: (m) => <StockBadge status={m.stock_status} /> },
            { key: 'batches', label: 'Batches', align: 'right', hideOn: 'md', render: (m) => m.batch_count },
            { key: 'expired', label: 'Expired held', align: 'right', hideOn: 'md', render: (m) => m.expired_qty ? <span className="font-semibold text-red-600">{m.expired_qty}</span> : <span className="text-slate-300">0</span> },
            { key: 'value', label: 'Value (cost)', align: 'right', hideOn: 'lg', render: (m) => money(m.stock_value) },
            { key: 'sup', label: 'Supplier', hideOn: 'xl', render: (m) => <span className="text-xs">{m.supplier_name || '—'}</span> },
          ]} />
        <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={setPage} />
      </>}
    </Card>
  );
}

function HistoryTab() {
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [f, setF] = useState({ type: '', direction: '', from: '', to: '' });
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [dq, f]);
  const { data, error, loading, reload } = useFetch('/stock/movements', { q: dq, ...f, page }, { topics: ['inventory'] });
  return (
    <Card>
      <div className="grid gap-2 border-b border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <SearchInput value={q} onChange={setQ} placeholder="Medicine, batch or reason" className="lg:col-span-2" />
        <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} aria-label="Movement type">
          <option value="">All movement types</option>{Object.entries(MOVEMENT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} aria-label="From date" />
        <Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} aria-label="To date" />
        <div className="sm:col-span-2 lg:col-span-5"><Tabs value={f.direction} onChange={(v) => setF({ ...f, direction: v })} tabs={[{ key: '', label: 'All' }, { key: 'in', label: 'Additions' }, { key: 'out', label: 'Reductions' }]} className="inline-flex" /></div>
      </div>
      <ErrorState error={error} onRetry={reload} />
      {loading && !data ? <Loading /> : data && <>
        <Table rows={data.rows} dense columns={[
          { key: 'when', label: 'Date & time', render: (r) => <span className="whitespace-nowrap text-xs">{dateTime(r.created_at)}</span> },
          { key: 'med', label: 'Medicine', render: (r) => <div><p className="font-medium">{r.medicine_name}</p><p className="font-mono text-[11px] text-slate-500">Batch {r.batch_no}</p></div> },
          { key: 'type', label: 'Type', render: (r) => <Badge tone={r.quantity > 0 ? 'green' : ['expired', 'damaged'].includes(r.type) ? 'red' : 'blue'}>{MOVEMENT_LABELS[r.type]}</Badge> },
          { key: 'qty', label: 'Change', align: 'right', render: (r) => <span className={cx('font-semibold', r.quantity > 0 ? 'text-mint-700' : 'text-red-600')}>{r.quantity > 0 ? '+' : ''}{r.quantity}</span> },
          { key: 'bal', label: 'Batch balance', align: 'right', hideOn: 'sm', render: (r) => r.balance_after },
          { key: 'reason', label: 'Reference / reason', hideOn: 'md', render: (r) => <span className="text-xs text-slate-600">{r.reason || '—'}</span> },
          { key: 'user', label: 'User', hideOn: 'lg', render: (r) => <span className="text-xs">{r.user_name || '—'}</span> },
        ]} />
        <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={setPage} />
      </>}
    </Card>
  );
}

export default function Stock() {
  const { can } = useAuth();
  const toast = useToast();
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') || 'levels');
  const [adjust, setAdjust] = useState(false);
  const { data: s } = useFetch('/stock/summary', null, { topics: ['inventory'] });
  const exp = (type, format) => download(`/reports/${type}`, { format }).catch((e) => toast.error(e.message));
  return (
    <div className="space-y-5">
      <PageHeader title="Stock Management" subtitle="Live stock across all batches — updated automatically by sales, purchases and adjustments" icon={Boxes}
        actions={<>
          {can('reports.view', 'reports.financial') && <>
            <Button variant="secondary" icon={FileDown} onClick={() => exp('stock', 'pdf')}>Stock report PDF</Button>
            <Button variant="secondary" icon={FileSpreadsheet} onClick={() => exp('stock', 'xlsx')}>Excel</Button>
          </>}
          {can('stock.adjust') && <Button icon={SlidersHorizontal} onClick={() => setAdjust(true)}>Adjust stock</Button>}
        </>} />
      {s && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <StatCard label="Medicines tracked" value={int(s.medicines)} icon={Package} tone="blue" />
          <StatCard label="Sellable units" value={int(s.units)} icon={Layers} tone="green" />
          <StatCard label="Low stock" value={int(s.low)} icon={AlertTriangle} tone="amber" onClick={() => setTab('levels')} />
          <StatCard label="Out of stock" value={int(s.out)} icon={XCircle} tone="red" />
          <StatCard label="Stock value (cost)" value={money0(s.stock_value)} sub={`${int(s.expired_units)} expired units excluded`} icon={IndianRupee} tone="violet" />
        </div>
      )}
      {s && (s.low > 0 || s.out > 0) && (
        <Alert tone="amber">{s.out} medicine(s) are out of stock and {s.low} are at or below their minimum level. {can('purchases.manage') && <Link className="font-semibold underline" to="/purchases/new">Create a purchase</Link>}</Alert>
      )}
      <Tabs value={tab} onChange={setTab} className="inline-flex" tabs={[{ key: 'levels', label: 'Stock levels', icon: Boxes }, { key: 'history', label: 'Adjustment & movement history', icon: History }]} />
      {tab === 'levels' ? <Levels initial={params.get('status') || ''} /> : <HistoryTab />}
      <AdjustStockModal open={adjust} onClose={() => setAdjust(false)} />
    </div>
  );
}
