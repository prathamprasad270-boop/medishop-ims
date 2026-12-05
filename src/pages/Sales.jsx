import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ReceiptIndianRupee, Plus, FileDown } from 'lucide-react';
import { useAuth, useFetch, useDebounced } from '../lib/app-state.jsx';
import { download } from '../lib/api.js';
import { money, dateTime, PAYMENT_LABELS } from '../lib/format.js';
import { PageHeader, Card, Button, SearchInput, Select, Input, Table, Pagination, Badge, Loading, ErrorState, EmptyState, useToast } from '../components/ui.jsx';

export default function Sales() {
  const { can } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [f, setF] = useState({ from: '', to: '', payment_method: '', status: '' });
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [dq, f]);
  const { data, error, loading, reload } = useFetch('/sales', { q: dq, ...f, page }, { topics: ['sales'], enabled: can('sales.view') });

  return (
    <div>
      <PageHeader title="Sales & Billing" subtitle="All invoices, with print and PDF download" icon={ReceiptIndianRupee}
        actions={<>
          {can('reports.financial') && <Button variant="secondary" icon={FileDown} onClick={() => download('/reports/sales-register', { format: 'xlsx', from: f.from || undefined, to: f.to || undefined }).catch((e) => toast.error(e.message))}>Export register</Button>}
          {can('sales.create') && <Button icon={Plus} onClick={() => nav('/sales/new')}>New bill</Button>}
        </>} />
      {!can('sales.view') ? (
        <Card><EmptyState icon={ReceiptIndianRupee} title="Start a new bill" action={<Button icon={Plus} onClick={() => nav('/sales/new')}>New bill</Button>}>Your role can create bills but not browse past sales.</EmptyState></Card>
      ) : (
        <Card>
          <div className="grid gap-2 border-b border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-6">
            <SearchInput value={q} onChange={setQ} placeholder="Invoice no., customer or phone" className="lg:col-span-2" />
            <Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} aria-label="From" />
            <Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} aria-label="To" />
            <Select value={f.payment_method} onChange={(e) => setF({ ...f, payment_method: e.target.value })} aria-label="Payment method">
              <option value="">All payments</option><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option>
            </Select>
            <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} aria-label="Status">
              <option value="">All statuses</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option>
            </Select>
          </div>
          <ErrorState error={error} onRetry={reload} />
          {loading && !data ? <Loading /> : data && <>
            <div className="flex items-center justify-between bg-mint-50/60 px-5 py-2 text-sm">
              <span className="text-slate-600">{data.total} invoice(s)</span>
              <span className="font-semibold text-mint-800">Completed total: {money(data.sum)}</span>
            </div>
            <Table rows={data.rows} onRowClick={(s) => nav(`/invoice/${s.id}`)} rowClassName={(s) => (s.status === 'cancelled' ? 'opacity-60' : '')}
              columns={[
                { key: 'inv', label: 'Invoice', render: (s) => <span className="font-mono text-xs font-semibold text-brand-800">{s.invoice_no}</span> },
                { key: 'date', label: 'Date', render: (s) => <span className="whitespace-nowrap text-xs">{dateTime(s.created_at)}</span> },
                { key: 'cust', label: 'Customer', render: (s) => <div><p>{s.customer_name || 'Walk-in'}</p>{s.customer_phone && <p className="text-xs text-slate-500">{s.customer_phone}</p>}</div> },
                { key: 'units', label: 'Units', align: 'right', hideOn: 'md', render: (s) => s.units },
                { key: 'pay', label: 'Payment', hideOn: 'sm', render: (s) => <Badge tone="blue">{PAYMENT_LABELS[s.payment_method]}</Badge> },
                { key: 'tax', label: 'GST', align: 'right', hideOn: 'lg', render: (s) => money(s.tax_total) },
                { key: 'total', label: 'Total', align: 'right', render: (s) => <span className={s.status === 'cancelled' ? 'line-through' : 'font-semibold'}>{money(s.grand_total)}</span> },
                { key: 'status', label: 'Status', hideOn: 'sm', render: (s) => s.status === 'cancelled' ? <Badge tone="red">Cancelled</Badge> : <Badge tone="green">Paid</Badge> },
                { key: 'by', label: 'Billed by', hideOn: 'xl', render: (s) => <span className="text-xs">{s.user_name}</span> },
              ]} empty={<EmptyState icon={ReceiptIndianRupee} title="No invoices found" />} />
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={setPage} />
          </>}
        </Card>
      )}
    </div>
  );
}
