import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Truck, Plus } from 'lucide-react';
import { useAuth, useFetch, useDebounced } from '../lib/app-state.jsx';
import { money, date, dateTime } from '../lib/format.js';
import { PageHeader, Card, Button, SearchInput, Input, Tabs, Table, Pagination, Badge, Loading, ErrorState, EmptyState } from '../components/ui.jsx';

export const PurchaseStatus = ({ status }) =>
  status === 'pending' ? <Badge tone="amber">Pending verification</Badge> : status === 'completed' ? <Badge tone="green">Completed</Badge> : <Badge tone="slate">Cancelled</Badge>;

export default function Purchases() {
  const { can } = useAuth();
  const nav = useNavigate();
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [range, setRange] = useState({ from: '', to: '' });
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [status, dq, range]);
  const { data, error, loading, reload } = useFetch('/purchases', { status, q: dq, ...range, page }, { topics: ['purchases'] });
  const c = data?.counts || {};
  return (
    <div>
      <PageHeader title="Purchase Management" subtitle="Record supplier invoices. Stock is added only after a purchase is verified." icon={Truck}
        actions={can('purchases.manage') && <Button icon={Plus} onClick={() => nav('/purchases/new')}>New purchase</Button>} />
      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center">
          <Tabs value={status} onChange={setStatus} tabs={[
            { key: '', label: 'All', count: (c.pending || 0) + (c.completed || 0) + (c.cancelled || 0) },
            { key: 'pending', label: 'Pending', count: c.pending || 0 },
            { key: 'completed', label: 'Completed', count: c.completed || 0 },
            { key: 'cancelled', label: 'Cancelled', count: c.cancelled || 0 },
          ]} />
          <div className="grid flex-1 gap-2 sm:grid-cols-3 lg:ml-auto lg:max-w-xl">
            <SearchInput value={q} onChange={setQ} placeholder="Purchase #, invoice # or supplier" />
            <Input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} aria-label="From" />
            <Input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} aria-label="To" />
          </div>
        </div>
        <ErrorState error={error} onRetry={reload} />
        {loading && !data ? <Loading /> : data && <>
          <Table rows={data.rows} onRowClick={(p) => nav(`/purchases/${p.id}`)} columns={[
            { key: 'no', label: 'Purchase #', render: (p) => <span className="font-mono text-xs font-semibold text-brand-800">{p.purchase_no}</span> },
            { key: 'sup', label: 'Supplier', render: (p) => <div><p className="font-medium">{p.supplier_name}</p><p className="text-xs text-slate-500">Inv {p.supplier_invoice_no}</p></div> },
            { key: 'date', label: 'Invoice date', hideOn: 'sm', render: (p) => date(p.invoice_date) },
            { key: 'items', label: 'Items', align: 'right', hideOn: 'md', render: (p) => p.item_count },
            { key: 'total', label: 'Total', align: 'right', render: (p) => <span className="font-semibold">{money(p.total)}</span> },
            { key: 'status', label: 'Status', render: (p) => <PurchaseStatus status={p.status} /> },
            { key: 'created', label: 'Recorded', hideOn: 'lg', render: (p) => <span className="text-xs text-slate-500">{dateTime(p.created_at)}</span> },
          ]} empty={<EmptyState icon={Truck} title="No purchases found" action={can('purchases.manage') && <Button icon={Plus} onClick={() => nav('/purchases/new')}>New purchase</Button>} />} />
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={setPage} />
        </>}
      </Card>
    </div>
  );
}
