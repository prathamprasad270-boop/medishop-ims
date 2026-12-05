import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { Truck, Plus, Trash2, Save, ArrowLeft } from 'lucide-react';
import { api } from '../lib/api.js';
import { useFetch, useDebounced } from '../lib/app-state.jsx';
import { money, today, addDays } from '../lib/format.js';
import { PageHeader, Card, CardHeader, Button, Field, Input, Select, Alert, Loading, useToast, cx } from '../components/ui.jsx';

function MedicinePicker({ value, label, onPick, invalid }) {
  const [q, setQ] = useState(label || '');
  const [open, setOpen] = useState(false);
  const dq = useDebounced(q, 200);
  const ref = useRef(null);
  const { data } = useFetch('/medicines', { q: dq, pageSize: 8 }, { enabled: open && dq.length >= 1 });
  useEffect(() => setQ(label || ''), [label]);
  useEffect(() => {
    const h = (e) => !ref.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  return (
    <div ref={ref} className="relative">
      <Input value={q} invalid={invalid || (!value && q && !open)} placeholder="Search medicine…" onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }} />
      {open && dq && (
        <div className="absolute left-0 z-30 mt-1 max-h-64 w-[min(90vw,360px)] overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-xl">
          {data?.rows.map((m) => (
            <button key={m.id} type="button" className="block w-full px-3 py-2 text-left hover:bg-brand-50" onClick={() => { onPick(m); setQ(m.name); setOpen(false); }}>
              <span className="block text-sm font-medium">{m.name}</span>
              <span className="block text-xs text-slate-500">{m.code} · stock {m.available} · MRP {money(m.selling_price)}</span>
            </button>
          ))}
          {data && !data.rows.length && <p className="px-3 py-3 text-sm text-slate-500">No match. <Link to="/medicines?new=1" className="link">Add a new medicine</Link> first.</p>}
        </div>
      )}
    </div>
  );
}

const blankItem = () => ({ key: Math.random(), medicine_id: '', medicine_name: '', batch_no: '', mfg_date: '', expiry_date: addDays(today(), 540), quantity: '', free_quantity: '0', purchase_price: '', selling_price: '', gst_rate: '12' });

export default function PurchaseEditor() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { data: sup } = useFetch('/suppliers', { pageSize: 200 });
  const { data: existing, loading } = useFetch(id ? `/purchases/${id}` : null, null, { enabled: !!id });
  const [head, setHead] = useState({ supplier_id: '', supplier_invoice_no: '', invoice_date: today(), notes: '' });
  const [items, setItems] = useState([blankItem()]);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!existing) return;
    setHead({ supplier_id: String(existing.supplier_id), supplier_invoice_no: existing.supplier_invoice_no, invoice_date: existing.invoice_date, notes: existing.notes || '' });
    setItems(existing.items.map((it) => ({ key: it.id, ...Object.fromEntries(Object.entries(it).map(([k, v]) => [k, v === null ? '' : String(v)])), medicine_id: it.medicine_id })));
  }, [existing]);

  const upd = (key, patch) => setItems((s) => s.map((it) => (it.key === key ? { ...it, ...patch } : it)));
  const lines = items.map((it) => {
    const base = (Number(it.quantity) || 0) * (Number(it.purchase_price) || 0);
    return { base, tax: (base * (Number(it.gst_rate) || 0)) / 100 };
  });
  const subtotal = lines.reduce((s, l) => s + l.base, 0);
  const tax = lines.reduce((s, l) => s + l.tax, 0);

  const save = async () => {
    setErrors({}); setFormError(null); setSaving(true);
    try {
      const body = { ...head, items: items.map(({ key, medicine_name, ...rest }) => ({ ...rest, medicine_id: Number(rest.medicine_id) || undefined })) };
      const p = id ? await api(`/purchases/${id}`, { method: 'PUT', body }) : await api('/purchases', { method: 'POST', body });
      toast.success(id ? 'Purchase updated' : `Purchase ${p.purchase_no} saved — verify it to add stock`);
      nav(`/purchases/${p.id}`);
    } catch (e) {
      setErrors(e.details?.fields || {});
      setFormError(e.message);
    } finally { setSaving(false); }
  };
  if (id && loading && !existing) return <Loading />;
  if (existing && existing.status !== 'pending') return <Alert tone="amber">Only pending purchases can be edited. <Link className="underline" to={`/purchases/${id}`}>Back</Link></Alert>;
  const err = (i, k) => errors[`items.${i}.${k}`];

  return (
    <div className="space-y-5">
      <PageHeader title={id ? `Edit ${existing?.purchase_no}` : 'New purchase'} subtitle="Enter the supplier's invoice. Stock is added when the purchase is verified." icon={Truck}
        actions={<><Link to={id ? `/purchases/${id}` : '/purchases'}><Button variant="secondary" icon={ArrowLeft}>Cancel</Button></Link><Button icon={Save} onClick={save} loading={saving}>Save as pending</Button></>} />
      {formError && <Alert tone="red">{formError}</Alert>}
      <Card className="p-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Supplier" required error={errors.supplier_id}>
            <Select value={head.supplier_id} onChange={(e) => setHead({ ...head, supplier_id: e.target.value })} invalid={!!errors.supplier_id}>
              <option value="">Select supplier…</option>{sup?.rows.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="Supplier invoice no." required error={errors.supplier_invoice_no}><Input value={head.supplier_invoice_no} onChange={(e) => setHead({ ...head, supplier_invoice_no: e.target.value })} invalid={!!errors.supplier_invoice_no} /></Field>
          <Field label="Invoice date" required error={errors.invoice_date}><Input type="date" value={head.invoice_date} onChange={(e) => setHead({ ...head, invoice_date: e.target.value })} /></Field>
          <Field label="Notes"><Input value={head.notes} onChange={(e) => setHead({ ...head, notes: e.target.value })} placeholder="Optional" /></Field>
        </div>
      </Card>

      <Card>
        <CardHeader title="Items" subtitle="Each line becomes (or tops up) a batch with its own expiry" action={<Button size="sm" variant="soft" icon={Plus} onClick={() => setItems((s) => [...s, blankItem()])}>Add line</Button>} />
        <div className="divide-y divide-slate-100">
          {items.map((it, i) => (
            <div key={it.key} className="grid gap-2 px-4 py-3 sm:grid-cols-6 lg:grid-cols-[minmax(170px,2.4fr)_1.1fr_1.45fr_1.45fr_0.8fr_0.7fr_1fr_1fr_0.95fr_auto] lg:items-end">
              <Field label={i === 0 ? 'Medicine' : undefined} error={err(i, 'medicine_id')} className="sm:col-span-3 lg:col-span-1">
                <MedicinePicker value={it.medicine_id} label={it.medicine_name} invalid={!!err(i, 'medicine_id')}
                  onPick={(m) => upd(it.key, { medicine_id: m.id, medicine_name: m.name, purchase_price: it.purchase_price || String(m.purchase_price), selling_price: it.selling_price || String(m.selling_price), gst_rate: String(Number(m.gst_rate)) })} />
              </Field>
              <Field label={i === 0 ? 'Batch no.' : undefined} error={err(i, 'batch_no')} className="sm:col-span-3 lg:col-span-1"><Input value={it.batch_no} onChange={(e) => upd(it.key, { batch_no: e.target.value })} invalid={!!err(i, 'batch_no')} /></Field>
              <Field label={i === 0 ? 'Mfg' : undefined} className="sm:col-span-2 lg:col-span-1"><Input type="date" value={it.mfg_date} onChange={(e) => upd(it.key, { mfg_date: e.target.value })} className="px-2" /></Field>
              <Field label={i === 0 ? 'Expiry' : undefined} error={err(i, 'expiry_date')} className="sm:col-span-2 lg:col-span-1"><Input type="date" value={it.expiry_date} onChange={(e) => upd(it.key, { expiry_date: e.target.value })} className="px-2" /></Field>
              <Field label={i === 0 ? 'Qty' : undefined} error={err(i, 'quantity')} className="sm:col-span-1 lg:col-span-1"><Input type="number" min="1" value={it.quantity} onChange={(e) => upd(it.key, { quantity: e.target.value })} invalid={!!err(i, 'quantity')} /></Field>
              <Field label={i === 0 ? 'Free' : undefined} className="sm:col-span-1 lg:col-span-1"><Input type="number" min="0" value={it.free_quantity} onChange={(e) => upd(it.key, { free_quantity: e.target.value })} /></Field>
              <Field label={i === 0 ? 'Cost ₹' : undefined} error={err(i, 'purchase_price')} className="sm:col-span-2 lg:col-span-1"><Input type="number" step="0.01" value={it.purchase_price} onChange={(e) => upd(it.key, { purchase_price: e.target.value })} /></Field>
              <Field label={i === 0 ? 'MRP ₹' : undefined} error={err(i, 'selling_price')} className="sm:col-span-2 lg:col-span-1"><Input type="number" step="0.01" value={it.selling_price} onChange={(e) => upd(it.key, { selling_price: e.target.value })} /></Field>
              <Field label={i === 0 ? 'GST' : undefined} className="sm:col-span-1 lg:col-span-1">
                <Select value={it.gst_rate} onChange={(e) => upd(it.key, { gst_rate: e.target.value })} className="px-2">{[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}</Select>
              </Field>
              <div className={cx('flex items-center justify-between gap-2 sm:col-span-1 lg:col-span-1', i === 0 && 'lg:pb-0')}>
                <span className="text-sm font-semibold tabular-nums">{money(lines[i].base + lines[i].tax)}</span>
                <button type="button" disabled={items.length === 1} onClick={() => setItems((s) => s.filter((x) => x.key !== it.key))} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30" aria-label="Remove line"><Trash2 className="size-4" /></button>
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-col items-end gap-1 border-t border-slate-100 bg-slate-50/60 px-5 py-4 text-sm">
          <p className="text-slate-600">Subtotal <span className="ml-6 inline-block w-28 text-right tabular-nums">{money(subtotal)}</span></p>
          <p className="text-slate-600">GST <span className="ml-6 inline-block w-28 text-right tabular-nums">{money(tax)}</span></p>
          <p className="text-base font-bold">Total <span className="ml-6 inline-block w-28 text-right tabular-nums">{money(subtotal + tax)}</span></p>
        </div>
      </Card>
    </div>
  );
}
