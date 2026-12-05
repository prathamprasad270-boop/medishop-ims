import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Power, Trash2, PackagePlus, SlidersHorizontal, Ban, Pill, Layers, History, Info } from 'lucide-react';
import { useAuth, useFetch } from '../lib/app-state.jsx';
import { api } from '../lib/api.js';
import { money, int, date, dateTime, MOVEMENT_LABELS } from '../lib/format.js';
import { Card, CardHeader, Button, Badge, StockBadge, ExpiryBadge, ScheduleBadge, KeyValue, Table, Loading, ErrorState, useConfirm, useToast, StatCard, cx } from '../components/ui.jsx';
import MedicineForm from './MedicineForm.jsx';
import { AdjustStockModal, WriteOffModal, AddBatchModal } from './stock-modals.jsx';

export default function MedicineDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const { data, error, loading, reload } = useFetch(`/medicines/${id}`, null, { topics: ['inventory', 'sales', 'purchases'] });
  const [edit, setEdit] = useState(false);
  const [addBatch, setAddBatch] = useState(false);
  const [adjust, setAdjust] = useState(null);
  const [writeoff, setWriteoff] = useState(null);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const { medicine: m, batches, movements } = data;

  const toggleActive = async () => {
    const ok = await confirm({ title: m.is_active ? 'Deactivate medicine?' : 'Reactivate medicine?', message: m.is_active ? `${m.name} will be hidden from billing and lists. Its history is kept.` : `${m.name} will be available for billing again.`, confirmLabel: m.is_active ? 'Deactivate' : 'Reactivate', danger: m.is_active });
    if (!ok) return;
    try { await api(`/medicines/${m.id}/status`, { method: 'POST', body: { active: !m.is_active } }); toast.success(m.is_active ? 'Medicine deactivated' : 'Medicine reactivated'); reload(); } catch (e) { toast.error(e.message); }
  };
  const remove = async () => {
    const ok = await confirm({ title: 'Delete medicine permanently?', message: 'Only medicines with no batches or transactions can be deleted. This cannot be undone.', confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    try { await api(`/medicines/${m.id}`, { method: 'DELETE' }); toast.success('Medicine deleted'); nav('/medicines'); } catch (e) { toast.error(e.message); }
  };
  const batchRows = batches.map((b) => ({ ...b, medicine_name: m.name }));

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <Link to="/medicines" className="mt-1 rounded-lg p-1.5 text-slate-500 hover:bg-slate-200" aria-label="Back"><ArrowLeft className="size-5" /></Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-slate-900">{m.name}</h1>
              <StockBadge status={m.stock_status} />
              <ScheduleBadge schedule={m.schedule} />
              {!m.is_active && <Badge tone="slate" icon={Ban}>Inactive</Badge>}
            </div>
            <p className="mt-0.5 text-sm text-slate-500"><span className="font-mono">{m.code}</span> · {[m.generic_name, m.strength, m.dosage_form, m.pack_size].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {can('stock.adjust') && <Button variant="secondary" icon={SlidersHorizontal} onClick={() => setAdjust(batchRows.find((b) => b.quantity > 0) || batchRows[0] || null)} disabled={!batches.length}>Adjust stock</Button>}
          {can('stock.adjust') && <Button variant="secondary" icon={PackagePlus} onClick={() => setAddBatch(true)}>Add batch</Button>}
          {can('inventory.manage') && <>
            <Button variant="secondary" icon={Power} onClick={toggleActive}>{m.is_active ? 'Deactivate' : 'Reactivate'}</Button>
            {!batches.length && <Button variant="secondary" icon={Trash2} onClick={remove}>Delete</Button>}
            <Button icon={Pencil} onClick={() => setEdit(true)}>Edit</Button>
          </>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Available (sellable)" value={int(m.available)} sub={`Minimum ${m.min_stock}`} icon={Pill} tone={m.stock_status === 'ok' ? 'green' : m.stock_status === 'low' ? 'amber' : 'red'} />
        <StatCard label="Expired, held" value={int(m.expired_qty)} sub="Not sellable — write off" icon={Ban} tone={m.expired_qty ? 'red' : 'slate'} />
        <StatCard label="Next expiry" value={m.next_expiry ? date(m.next_expiry) : '—'} sub="Earliest sellable batch (sold first)" icon={Layers} tone="blue" />
        <StatCard label="MRP / cost" value={money(m.selling_price)} sub={`Cost ${money(m.purchase_price)} · GST ${m.gst_rate}%`} icon={Info} tone="violet" />
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-1">
          <CardHeader title="Medicine information" icon={Info} />
          <div className="p-5">
            <KeyValue items={[
              ['Medicine ID', m.code], ['Generic name', m.generic_name], ['Brand name', m.brand_name], ['Category', m.category],
              ['Manufacturer', m.manufacturer], ['Dosage form', m.dosage_form], ['Strength', m.strength], ['Pack size', m.pack_size],
              ['Drug schedule', m.schedule], ['HSN code', m.hsn_code], ['GST rate', `${m.gst_rate}%`], ['Minimum stock', m.min_stock],
              ['Barcode', m.barcode], ['Storage location', m.storage_location],
              ['Supplier', m.supplier_id ? <Link className="link" to={`/suppliers/${m.supplier_id}`}>{m.supplier_name}</Link> : null],
              ['Supplier phone', m.supplier_phone], ['Added', `${dateTime(m.created_at)}${m.created_by_name ? ' by ' + m.created_by_name : ''}`], ['Last updated', dateTime(m.updated_at)],
            ]} />
            {m.description && <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">{m.description}</p>}
          </div>
        </Card>

        <div className="min-w-0 space-y-5 xl:col-span-2">
          <Card>
            <CardHeader title="Batches" subtitle="Each batch has its own quantity and expiry. Sales take from the earliest-expiring sellable batch first." icon={Layers} />
            <Table rows={batchRows} rowClassName={(b) => cx(b.days_left <= 0 && b.quantity > 0 && 'bg-red-50/50', b.quantity === 0 && 'text-slate-400')}
              columns={[
                { key: 'batch_no', label: 'Batch', render: (b) => <span className="font-mono text-xs font-semibold">{b.batch_no}</span> },
                { key: 'mfg', label: 'Mfg', hideOn: 'md', render: (b) => <span className="whitespace-nowrap">{date(b.mfg_date)}</span> },
                { key: 'exp', label: 'Expiry', render: (b) => <div className="flex items-center gap-2 whitespace-nowrap">{date(b.expiry_date)} {b.quantity > 0 && <ExpiryBadge days={b.days_left} />}</div> },
                { key: 'qty', label: 'Qty', align: 'right', render: (b) => <span className="font-semibold">{b.quantity}</span> },
                { key: 'pp', label: 'Cost', align: 'right', hideOn: 'sm', render: (b) => money(b.purchase_price) },
                { key: 'sp', label: 'MRP', align: 'right', render: (b) => money(b.selling_price) },
                { key: 'sup', label: 'Supplier', hideOn: 'xl', render: (b) => <span className="text-xs">{b.supplier_name || '—'}</span> },
                {
                  key: 'act', label: '', align: 'right', render: (b) => b.quantity > 0 && (
                    <div className="flex justify-end gap-1">
                      {can('stock.adjust') && <Button size="sm" variant="ghost" onClick={() => setAdjust(b)}>Adjust</Button>}
                      {can('expiry.writeoff') && <Button size="sm" variant={b.days_left <= 0 ? 'danger' : 'ghost'} onClick={() => setWriteoff(b)}>Write off</Button>}
                    </div>
                  ),
                },
              ]} />
          </Card>

          <Card>
            <CardHeader title="Stock movement history" subtitle="Last 50 movements for this medicine" icon={History} />
            <div className="max-h-[480px] overflow-y-auto">
            <Table rows={movements} dense columns={[
              { key: 'when', label: 'When', render: (r) => <span className="whitespace-nowrap text-xs">{dateTime(r.created_at)}</span> },
              { key: 'type', label: 'Type', render: (r) => <Badge tone={r.quantity > 0 ? 'green' : ['expired', 'damaged'].includes(r.type) ? 'red' : 'blue'}>{MOVEMENT_LABELS[r.type]}</Badge> },
              { key: 'batch', label: 'Batch', render: (r) => <span className="font-mono text-xs">{r.batch_no}</span> },
              { key: 'qty', label: 'Change', align: 'right', render: (r) => <span className={cx('font-semibold', r.quantity > 0 ? 'text-mint-700' : 'text-red-600')}>{r.quantity > 0 ? '+' : ''}{r.quantity}</span> },
              { key: 'bal', label: 'Batch bal.', align: 'right', hideOn: 'sm', render: (r) => r.balance_after },
              { key: 'reason', label: 'Reference / reason', hideOn: 'md', render: (r) => <span className="text-xs text-slate-600">{r.reason}</span> },
              { key: 'user', label: 'By', hideOn: 'lg', render: (r) => <span className="text-xs">{r.user_name || '—'}</span> },
            ]} />
            </div>
          </Card>
        </div>
      </div>

      <MedicineForm open={edit} onClose={() => setEdit(false)} medicine={m} onSaved={reload} />
      <AddBatchModal open={addBatch} onClose={() => setAddBatch(false)} medicine={m} onDone={reload} />
      <AdjustStockModal open={!!adjust} onClose={() => setAdjust(null)} batch={adjust} onDone={reload} />
      <WriteOffModal open={!!writeoff} onClose={() => setWriteoff(null)} batch={writeoff} onDone={reload} />
    </div>
  );
}
