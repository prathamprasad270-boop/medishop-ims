// Modals shared by Medicine detail, Stock and Expiry pages.
import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { date, today, addDays, money } from '../lib/format.js';
import { Modal, Button, Field, Input, Select, Textarea, Alert, useForm, useToast, Tabs, ExpiryBadge, SearchInput } from '../components/ui.jsx';
import { useDebounced, useFetch } from '../lib/app-state.jsx';

export function AdjustStockModal({ open, onClose, batch, onDone }) {
  const toast = useToast();
  const f = useForm({ direction: 'out', quantity: '', reason: '' });
  const [picked, setPicked] = useState(null);
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const { data: found } = useFetch('/stock/batches', { q: dq }, { enabled: open && !batch && dq.length >= 2 });
  useEffect(() => { if (open) { f.setValues({ direction: 'out', quantity: '', reason: '' }); f.setErrors({}); setPicked(null); setQ(''); } /* eslint-disable-next-line */ }, [open]);
  const b = batch || picked;
  const qty = Number(f.values.quantity) || 0;
  const after = b ? b.quantity + (f.values.direction === 'in' ? qty : -qty) : null;

  const save = () => f.submit(async (v) => {
    const r = await api('/stock/adjust', { method: 'POST', body: { ...v, batch_id: b.id } });
    toast.success(`Stock updated: batch ${b.batch_no} now ${r.after}`);
    onDone?.();
    onClose();
  }).catch(() => {});

  return (
    <Modal open={open} onClose={onClose} title="Adjust stock" subtitle="Record a correction after a physical count, return, or found stock. Every adjustment is logged."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={f.submitting} disabled={!b || after < 0}>Save adjustment</Button></>}>
      <div className="space-y-4">
        {f.errors._form && <Alert tone="red">{f.errors._form}</Alert>}
        {!batch && (
          <div>
            <SearchInput value={q} onChange={setQ} placeholder="Find batch by medicine name or batch number" autoFocus />
            {!picked && found && (
              <div className="mt-2 max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                {found.map((x) => (
                  <button key={x.id} type="button" onClick={() => setPicked(x)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-brand-50">
                    <span><span className="font-medium">{x.medicine_name}</span><span className="block text-xs text-slate-500">Batch {x.batch_no} · exp {date(x.expiry_date)}</span></span>
                    <span className="text-xs font-semibold">Qty {x.quantity}</span>
                  </button>
                ))}
                {!found.length && <p className="px-3 py-4 text-center text-sm text-slate-500">No batches found</p>}
              </div>
            )}
          </div>
        )}
        {b && (
          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3 text-sm">
            <div><p className="font-semibold">{b.medicine_name || 'Batch'} · {b.batch_no}</p><p className="text-xs text-slate-500">Expiry {date(b.expiry_date)}</p></div>
            <div className="text-right"><p className="text-xs text-slate-500">Current</p><p className="text-lg font-bold">{b.quantity}</p></div>
            {!batch && <Button size="sm" variant="ghost" onClick={() => setPicked(null)}>Change</Button>}
          </div>
        )}
        <Tabs value={f.values.direction} onChange={(v) => f.set('direction', v)} tabs={[{ key: 'out', label: 'Remove stock (−)' }, { key: 'in', label: 'Add stock (+)' }]} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Quantity" required error={f.errors.quantity}><Input type="number" min="1" {...f.bind('quantity')} /></Field>
          <Field label="Balance after">
            <div className={`input flex items-center font-semibold ${after < 0 ? 'text-red-600' : ''}`}>{after === null ? '—' : after}{after < 0 && <span className="ml-2 text-xs font-normal">cannot go below zero</span>}</div>
          </Field>
        </div>
        <Field label="Reason" required error={f.errors.reason}>
          <Input list="adj-reasons" placeholder="Why is this adjustment needed?" {...f.bind('reason')} />
          <datalist id="adj-reasons">{['Physical stock count correction', 'Customer return (unopened)', 'Returned to supplier', 'Found during audit', 'Free sample received', 'Transferred to another branch'].map((r) => <option key={r} value={r} />)}</datalist>
        </Field>
      </div>
    </Modal>
  );
}

export function WriteOffModal({ open, onClose, batch, onDone }) {
  const toast = useToast();
  const expired = batch && batch.days_left !== undefined ? batch.days_left <= 0 : batch && batch.expiry_date <= today();
  const f = useForm({ kind: 'expired', quantity: '', note: '' });
  useEffect(() => { if (open && batch) { f.setValues({ kind: expired ? 'expired' : 'damaged', quantity: String(batch.quantity), note: '' }); f.setErrors({}); } /* eslint-disable-next-line */ }, [open, batch]);
  if (!batch) return null;
  const save = () => f.submit(async (v) => {
    await api('/expiry/writeoff', { method: 'POST', body: { ...v, batch_id: batch.id } });
    toast.success(`${v.quantity} unit(s) written off as ${v.kind}`);
    onDone?.();
    onClose();
  }).catch(() => {});
  return (
    <Modal open={open} onClose={onClose} title="Record expired / damaged stock" size="sm"
      subtitle="Removes units from inventory and records the loss in the write-off register."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" onClick={save} loading={f.submitting}>Write off</Button></>}>
      <div className="space-y-4">
        {f.errors._form && <Alert tone="red">{f.errors._form}</Alert>}
        <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm">
          <p className="font-semibold">{batch.medicine_name} · batch {batch.batch_no}</p>
          <p className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">Expiry {date(batch.expiry_date)} <ExpiryBadge days={batch.days_left} /> · {batch.quantity} in stock{batch.purchase_price ? ` · cost ${money(batch.purchase_price)}/unit` : ''}</p>
        </div>
        <Field label="Type">
          <Select {...f.bind('kind')}>
            <option value="expired" disabled={!expired}>Expired{!expired ? ' (batch not yet expired)' : ''}</option>
            <option value="damaged">Damaged / broken / spoiled</option>
          </Select>
        </Field>
        <Field label="Quantity" required error={f.errors.quantity}><Input type="number" min="1" max={batch.quantity} {...f.bind('quantity')} /></Field>
        <Field label="Note"><Textarea placeholder="e.g. Sent for destruction via authorised agency" {...f.bind('note')} /></Field>
      </div>
    </Modal>
  );
}

export function AddBatchModal({ open, onClose, medicine, onDone }) {
  const toast = useToast();
  const f = useForm({});
  useEffect(() => {
    if (open && medicine) {
      f.setValues({ batch_no: '', mfg_date: '', expiry_date: addDays(today(), 365), quantity: '', purchase_price: String(medicine.purchase_price), selling_price: String(medicine.selling_price), reason: 'Opening stock' });
      f.setErrors({});
    } /* eslint-disable-next-line */
  }, [open, medicine]);
  if (!medicine) return null;
  const save = () => f.submit(async (v) => {
    await api(`/medicines/${medicine.id}/batches`, { method: 'POST', body: v });
    toast.success(`Batch ${v.batch_no} added`);
    onDone?.();
    onClose();
  }).catch(() => {});
  return (
    <Modal open={open} onClose={onClose} title="Add batch" subtitle={`${medicine.name} — for opening stock or stock found during an audit. Supplier deliveries should go through Purchases.`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={f.submitting}>Add batch</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {f.errors._form && <Alert tone="red" className="sm:col-span-2">{f.errors._form}</Alert>}
        <Field label="Batch number" required error={f.errors.batch_no}><Input {...f.bind('batch_no')} /></Field>
        <Field label="Quantity" required error={f.errors.quantity}><Input type="number" min="0" {...f.bind('quantity')} /></Field>
        <Field label="Manufacturing date" error={f.errors.mfg_date}><Input type="date" {...f.bind('mfg_date')} /></Field>
        <Field label="Expiry date" required error={f.errors.expiry_date}><Input type="date" {...f.bind('expiry_date')} /></Field>
        <Field label="Purchase price (₹)" required error={f.errors.purchase_price}><Input type="number" step="0.01" {...f.bind('purchase_price')} /></Field>
        <Field label="Selling price / MRP (₹)" required error={f.errors.selling_price}><Input type="number" step="0.01" {...f.bind('selling_price')} /></Field>
        <Field label="Reason" className="sm:col-span-2"><Input {...f.bind('reason')} /></Field>
      </div>
    </Modal>
  );
}
