import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Pencil, Ban, Truck, PackageCheck } from 'lucide-react';
import { useAuth, useFetch } from '../lib/app-state.jsx';
import { api } from '../lib/api.js';
import { money, date, dateTime } from '../lib/format.js';
import { Card, CardHeader, Button, KeyValue, Table, Loading, ErrorState, Alert, useConfirm, useToast } from '../components/ui.jsx';
import { PurchaseStatus } from './Purchases.jsx';

export default function PurchaseDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const { data: p, error, loading, reload } = useFetch(`/purchases/${id}`, null, { topics: ['purchases'] });
  if (loading && !p) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const units = p.items.reduce((s, i) => s + i.quantity + i.free_quantity, 0);

  const verify = async () => {
    const ok = await confirm({ title: 'Verify purchase and add stock?', message: `Confirm you have physically checked the goods. ${units} units across ${p.items.length} line(s) will be added to inventory. This cannot be undone (use stock adjustments for corrections).`, confirmLabel: 'Verify & add stock' });
    if (!ok) return;
    try { const r = await api(`/purchases/${p.id}/verify`, { method: 'POST' }); toast.success(`${r.units} units added to stock`); reload(); } catch (e) { toast.error(e.message); }
  };
  const cancel = async () => {
    const reason = await confirm({ title: 'Cancel this purchase?', message: 'No stock will be added. The record is kept for history.', input: 'Reason', confirmLabel: 'Cancel purchase', danger: true });
    if (!reason) return;
    try { await api(`/purchases/${p.id}/cancel`, { method: 'POST', body: { reason: reason === true ? '' : reason } }); toast.success('Purchase cancelled'); reload(); } catch (e) { toast.error(e.message); }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <Link to="/purchases" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200" aria-label="Back"><ArrowLeft className="size-5" /></Link>
          <div>
            <div className="flex items-center gap-2"><h1 className="text-xl font-bold">{p.purchase_no}</h1><PurchaseStatus status={p.status} /></div>
            <p className="text-sm text-slate-500">{p.supplier_name} · invoice {p.supplier_invoice_no} · {date(p.invoice_date)}</p>
          </div>
        </div>
        {p.status === 'pending' && (
          <div className="flex flex-wrap gap-2">
            {can('purchases.manage') && <Button variant="secondary" icon={Ban} onClick={cancel}>Cancel</Button>}
            {can('purchases.manage') && <Button variant="secondary" icon={Pencil} onClick={() => nav(`/purchases/${p.id}/edit`)}>Edit</Button>}
            {can('purchases.verify') && <Button variant="success" icon={CheckCircle2} onClick={verify}>Verify & add to stock</Button>}
          </div>
        )}
      </div>
      {p.status === 'pending' && <Alert tone="amber" icon={PackageCheck}>This purchase has not been verified. Stock will be updated only after verification{!can('purchases.verify') ? ' by an authorised user' : ''}.</Alert>}

      <div className="grid gap-5 xl:grid-cols-3">
        <Card>
          <CardHeader title="Purchase details" icon={Truck} />
          <div className="p-5">
            <KeyValue cols={2} items={[
              ['Supplier', <Link className="link" to={`/suppliers/${p.supplier_id}`}>{p.supplier_name}</Link>], ['Supplier GSTIN', p.supplier_gstin],
              ['Supplier invoice', p.supplier_invoice_no], ['Invoice date', date(p.invoice_date)], ['Recorded by', p.created_by_name], ['Recorded at', dateTime(p.created_at)],
              ['Verified by', p.verified_by_name], ['Verified at', p.verified_at ? dateTime(p.verified_at) : null],
              ['Subtotal', money(p.subtotal)], ['GST', money(p.tax_total)], ['Total', <b>{money(p.total)}</b>], ['Units', units],
            ]} />
            {p.notes && <p className="mt-4 whitespace-pre-line rounded-xl bg-slate-50 p-3 text-sm text-slate-600">{p.notes}</p>}
          </div>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader title={`Items (${p.items.length})`} />
          <Table rows={p.items} columns={[
            { key: 'm', label: 'Medicine', render: (i) => <Link className="link" to={`/medicines/${i.medicine_id}`}>{i.medicine_name}</Link> },
            { key: 'b', label: 'Batch', render: (i) => <span className="font-mono text-xs">{i.batch_no}</span> },
            { key: 'e', label: 'Expiry', render: (i) => date(i.expiry_date) },
            { key: 'q', label: 'Qty', align: 'right', render: (i) => <>{i.quantity}{i.free_quantity > 0 && <span className="text-xs text-mint-700"> +{i.free_quantity} free</span>}</> },
            { key: 'c', label: 'Cost', align: 'right', hideOn: 'sm', render: (i) => money(i.purchase_price) },
            { key: 's', label: 'MRP', align: 'right', hideOn: 'md', render: (i) => money(i.selling_price) },
            { key: 'g', label: 'GST', align: 'right', hideOn: 'md', render: (i) => `${Number(i.gst_rate)}%` },
            { key: 't', label: 'Total', align: 'right', render: (i) => <b>{money(i.line_total)}</b> },
          ]} />
        </Card>
      </div>
    </div>
  );
}
