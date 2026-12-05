import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { today, addDays } from '../lib/format.js';
import { Modal, Button, Field, Input, Select, Textarea, Alert, useForm, useToast, Checkbox } from '../components/ui.jsx';

const EMPTY = {
  name: '', generic_name: '', brand_name: '', category: '', manufacturer: '', dosage_form: 'Tablet', strength: '', pack_size: '',
  schedule: 'OTC', hsn_code: '30049099', gst_rate: '12', purchase_price: '', selling_price: '', min_stock: '10', supplier_id: '',
  barcode: '', storage_location: '', description: '',
};
const FORMS = ['Tablet', 'Capsule', 'Syrup', 'Suspension', 'Injection', 'Cream', 'Ointment', 'Gel', 'Lotion', 'Eye drops', 'Ear drops', 'Inhaler', 'Respules', 'Powder', 'Solution', 'Bandage', 'Device', 'Other'];

export default function MedicineForm({ open, onClose, medicine, onSaved, defaults }) {
  const toast = useToast();
  const [meta, setMeta] = useState({ categories: [], manufacturers: [], suppliers: [] });
  const [withBatch, setWithBatch] = useState(false);
  const [batch, setBatch] = useState({ batch_no: '', mfg_date: '', expiry_date: addDays(today(), 365), quantity: '' });
  const f = useForm(EMPTY);

  useEffect(() => {
    if (!open) return;
    api('/medicines/meta').then(setMeta).catch(() => {});
    if (medicine) {
      f.setValues(Object.fromEntries(Object.keys(EMPTY).map((k) => [k, medicine[k] === null || medicine[k] === undefined ? '' : String(medicine[k])])));
    } else {
      f.setValues({ ...EMPTY, gst_rate: String(defaults?.gst ?? 12), min_stock: String(defaults?.minStock ?? 10) });
      setWithBatch(false);
      setBatch({ batch_no: '', mfg_date: '', expiry_date: addDays(today(), 365), quantity: '' });
    }
    f.setErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, medicine]);

  const save = () => f.submit(async (v) => {
    const body = { ...v };
    if (!medicine && withBatch) {
      body.initial_batch = { ...batch, purchase_price: v.purchase_price, selling_price: v.selling_price, supplier_id: v.supplier_id };
    }
    const saved = medicine
      ? await api(`/medicines/${medicine.id}`, { method: 'PUT', body })
      : await api('/medicines', { method: 'POST', body });
    toast.success(medicine ? 'Medicine updated' : `Medicine ${saved.code} added`);
    onSaved?.(saved);
    onClose();
  }).catch(() => {});

  const margin = Number(f.values.selling_price) && Number(f.values.purchase_price)
    ? (((Number(f.values.selling_price) / (1 + Number(f.values.gst_rate) / 100)) - Number(f.values.purchase_price)) / Number(f.values.purchase_price)) * 100 : null;

  return (
    <Modal open={open} onClose={onClose} size="lg" title={medicine ? `Edit ${medicine.name}` : 'Add medicine'} subtitle={medicine ? medicine.code : 'A medicine ID is assigned automatically'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={f.submitting}>{medicine ? 'Save changes' : 'Add medicine'}</Button></>}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-5">
        {f.errors._form && <Alert tone="red">{f.errors._form}</Alert>}
        <section>
          <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">Identity</h4>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Medicine name" required error={f.errors.name} className="sm:col-span-2"><Input placeholder="e.g. Paracare 500 Tablet" {...f.bind('name')} /></Field>
            <Field label="Generic name" error={f.errors.generic_name}><Input placeholder="e.g. Paracetamol" {...f.bind('generic_name')} /></Field>
            <Field label="Brand name" error={f.errors.brand_name}><Input {...f.bind('brand_name')} /></Field>
            <Field label="Category" required error={f.errors.category}>
              <Input list="cat-list" placeholder="Choose or type a category" {...f.bind('category')} />
              <datalist id="cat-list">{meta.categories.map((c) => <option key={c} value={c} />)}</datalist>
            </Field>
            <Field label="Manufacturer" error={f.errors.manufacturer}>
              <Input list="mfr-list" {...f.bind('manufacturer')} />
              <datalist id="mfr-list">{meta.manufacturers.map((c) => <option key={c} value={c} />)}</datalist>
            </Field>
            <div className="grid grid-cols-3 gap-3 sm:col-span-2">
              <Field label="Form"><Select {...f.bind('dosage_form')}>{FORMS.map((x) => <option key={x}>{x}</option>)}</Select></Field>
              <Field label="Strength" error={f.errors.strength}><Input placeholder="500 mg" {...f.bind('strength')} /></Field>
              <Field label="Pack size" error={f.errors.pack_size}><Input placeholder="Strip of 10" {...f.bind('pack_size')} /></Field>
            </div>
          </div>
        </section>

        <section>
          <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">Regulatory, tax & pricing</h4>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Drug schedule" hint="H/H1/X need prescriber details at billing">
              <Select {...f.bind('schedule')}>
                <option value="OTC">OTC</option><option value="G">Schedule G</option><option value="H">Schedule H</option><option value="H1">Schedule H1</option><option value="X">Schedule X</option>
              </Select>
            </Field>
            <Field label="HSN code" error={f.errors.hsn_code}><Input inputMode="numeric" {...f.bind('hsn_code')} /></Field>
            <Field label="GST rate" error={f.errors.gst_rate}><Select {...f.bind('gst_rate')}>{[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}</Select></Field>
            <Field label="Minimum stock" required error={f.errors.min_stock} hint="Low-stock alert level"><Input type="number" min="0" {...f.bind('min_stock')} /></Field>
            <Field label="Purchase price (₹)" required error={f.errors.purchase_price} hint="Per unit, before GST"><Input type="number" step="0.01" min="0" {...f.bind('purchase_price')} /></Field>
            <Field label="Selling price / MRP (₹)" required error={f.errors.selling_price} hint={margin !== null ? `Margin ≈ ${margin.toFixed(1)}% on cost` : 'Per unit'}><Input type="number" step="0.01" min="0" {...f.bind('selling_price')} /></Field>
            <Field label="Primary supplier" className="sm:col-span-2">
              <Select {...f.bind('supplier_id')}><option value="">— None —</option>{meta.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}</Select>
            </Field>
          </div>
        </section>

        <section>
          <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">Storage & description</h4>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Barcode (optional)" error={f.errors.barcode}><Input placeholder="Scan or type" {...f.bind('barcode')} /></Field>
            <Field label="Storage location" error={f.errors.storage_location}><Input placeholder="e.g. Rack B2, Fridge 1" {...f.bind('storage_location')} /></Field>
            <Field label="Description" className="sm:col-span-2"><Textarea {...f.bind('description')} /></Field>
          </div>
        </section>

        {!medicine && (
          <section className="rounded-xl border border-mint-200 bg-mint-50/50 p-4">
            <Checkbox checked={withBatch} onChange={setWithBatch} label="Add opening stock now" description="Creates the first batch with its own expiry and quantity. You can also add stock later through a purchase." />
            {withBatch && (
              <div className="mt-3 grid gap-3 sm:grid-cols-4">
                <Field label="Batch number" required error={f.errors.batch_no}><Input value={batch.batch_no} onChange={(e) => setBatch({ ...batch, batch_no: e.target.value })} /></Field>
                <Field label="Mfg. date" error={f.errors.mfg_date}><Input type="date" value={batch.mfg_date} onChange={(e) => setBatch({ ...batch, mfg_date: e.target.value })} /></Field>
                <Field label="Expiry date" required error={f.errors.expiry_date}><Input type="date" value={batch.expiry_date} onChange={(e) => setBatch({ ...batch, expiry_date: e.target.value })} /></Field>
                <Field label="Quantity" required error={f.errors.quantity}><Input type="number" min="0" value={batch.quantity} onChange={(e) => setBatch({ ...batch, quantity: e.target.value })} /></Field>
              </div>
            )}
          </section>
        )}
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
