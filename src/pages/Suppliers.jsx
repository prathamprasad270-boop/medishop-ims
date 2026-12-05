import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Plus } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth, useFetch, useDebounced } from '../lib/app-state.jsx';
import { money, date } from '../lib/format.js';
import { PageHeader, Card, Button, SearchInput, Table, Pagination, Badge, Loading, ErrorState, EmptyState, Modal, Field, Input, Textarea, Alert, useForm, useToast, Checkbox } from '../components/ui.jsx';

const EMPTY = { name: '', contact_person: '', phone: '', email: '', address: '', gstin: '', drug_license_no: '', products_supplied: '', notes: '' };

export function SupplierForm({ open, onClose, supplier, onSaved }) {
  const toast = useToast();
  const f = useForm(EMPTY);
  useEffect(() => {
    if (open) { f.setValues(supplier ? Object.fromEntries(Object.keys(EMPTY).map((k) => [k, supplier[k] ?? ''])) : EMPTY); f.setErrors({}); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, supplier]);
  const save = () => f.submit(async (v) => {
    const s = supplier ? await api(`/suppliers/${supplier.id}`, { method: 'PUT', body: v }) : await api('/suppliers', { method: 'POST', body: v });
    toast.success(supplier ? 'Supplier updated' : `Supplier ${s.code} added`);
    onSaved?.(s);
    onClose();
  }).catch(() => {});
  return (
    <Modal open={open} onClose={onClose} title={supplier ? `Edit ${supplier.name}` : 'Add supplier'} subtitle={supplier?.code || 'A supplier ID is assigned automatically'} size="lg"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={f.submitting}>{supplier ? 'Save changes' : 'Add supplier'}</Button></>}>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
        {f.errors._form && <Alert tone="red" className="sm:col-span-2">{f.errors._form}</Alert>}
        <Field label="Supplier / company name" required error={f.errors.name} className="sm:col-span-2"><Input {...f.bind('name')} /></Field>
        <Field label="Contact person" error={f.errors.contact_person}><Input {...f.bind('contact_person')} /></Field>
        <Field label="Phone" error={f.errors.phone}><Input inputMode="tel" {...f.bind('phone')} /></Field>
        <Field label="Email" error={f.errors.email}><Input type="email" {...f.bind('email')} /></Field>
        <Field label="GSTIN" error={f.errors.gstin} hint="15 characters, e.g. 27AAKFS1234A1Z5"><Input className="uppercase" {...f.bind('gstin')} /></Field>
        <Field label="Drug licence no." error={f.errors.drug_license_no}><Input {...f.bind('drug_license_no')} /></Field>
        <Field label="Business address" error={f.errors.address} className="sm:col-span-2"><Textarea rows={2} {...f.bind('address')} /></Field>
        <Field label="Products supplied" error={f.errors.products_supplied} className="sm:col-span-2" hint="Categories or brands this supplier provides"><Textarea rows={2} {...f.bind('products_supplied')} /></Field>
        <Field label="Notes" className="sm:col-span-2"><Textarea rows={2} {...f.bind('notes')} /></Field>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

export default function Suppliers() {
  const { can } = useAuth();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [inactive, setInactive] = useState(false);
  const [page, setPage] = useState(1);
  const [form, setForm] = useState(false);
  useEffect(() => setPage(1), [dq, inactive]);
  const { data, error, loading, reload } = useFetch('/suppliers', { q: dq, include_inactive: inactive ? '1' : '', page }, { topics: ['suppliers', 'purchases'] });
  return (
    <div>
      <PageHeader title="Suppliers" subtitle="Distributor database with purchase history" icon={Building2}
        actions={can('suppliers.manage') && <Button icon={Plus} onClick={() => setForm(true)}>Add supplier</Button>} />
      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center">
          <SearchInput value={q} onChange={setQ} placeholder="Search name, ID, contact, phone, GSTIN or products" className="sm:max-w-md sm:flex-1" />
          <Checkbox label="Show inactive" checked={inactive} onChange={setInactive} />
        </div>
        <ErrorState error={error} onRetry={reload} />
        {loading && !data ? <Loading /> : data && <>
          <Table rows={data.rows} onRowClick={(s) => nav(`/suppliers/${s.id}`)} rowClassName={(s) => (!s.is_active ? 'opacity-60' : '')} columns={[
            { key: 'code', label: 'ID', hideOn: 'md', render: (s) => <span className="font-mono text-xs text-slate-500">{s.code}</span> },
            { key: 'name', label: 'Supplier', render: (s) => <div><p className="font-semibold">{s.name} {!s.is_active && <Badge>Inactive</Badge>}</p><p className="text-xs text-slate-500">{s.contact_person || '—'}</p></div> },
            { key: 'phone', label: 'Phone', hideOn: 'sm', render: (s) => s.phone || '—' },
            { key: 'gstin', label: 'GSTIN', hideOn: 'lg', render: (s) => <span className="font-mono text-xs">{s.gstin || '—'}</span> },
            { key: 'meds', label: 'Medicines', align: 'right', hideOn: 'md', render: (s) => s.medicine_count },
            { key: 'pc', label: 'Purchases', align: 'right', hideOn: 'sm', render: (s) => s.purchase_count },
            { key: 'pv', label: 'Purchase value', align: 'right', render: (s) => money(s.purchase_value) },
            { key: 'last', label: 'Last purchase', hideOn: 'xl', render: (s) => (s.last_purchase ? date(s.last_purchase) : '—') },
          ]} empty={<EmptyState icon={Building2} title="No suppliers found" />} />
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={setPage} />
        </>}
      </Card>
      <SupplierForm open={form} onClose={() => setForm(false)} onSaved={(s) => nav(`/suppliers/${s.id}`)} />
    </div>
  );
}
