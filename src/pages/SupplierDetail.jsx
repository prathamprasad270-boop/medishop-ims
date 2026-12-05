import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Power, Building2, Truck, Pill, Plus } from 'lucide-react';
import { useAuth, useFetch } from '../lib/app-state.jsx';
import { api } from '../lib/api.js';
import { money, date } from '../lib/format.js';
import { Card, CardHeader, Button, KeyValue, Table, Loading, ErrorState, Badge, StatCard, EmptyState, useConfirm, useToast } from '../components/ui.jsx';
import { SupplierForm } from './Suppliers.jsx';
import { PurchaseStatus } from './Purchases.jsx';

export default function SupplierDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const [edit, setEdit] = useState(false);
  const { data, error, loading, reload } = useFetch(`/suppliers/${id}`, null, { topics: ['suppliers', 'purchases'] });
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const { supplier: s, purchases, medicines, stats } = data;
  const toggle = async () => {
    if (!(await confirm({ title: s.is_active ? 'Deactivate supplier?' : 'Reactivate supplier?', message: s.is_active ? 'They will no longer appear when creating purchases. History is kept.' : 'They will be available for new purchases again.', danger: s.is_active, confirmLabel: s.is_active ? 'Deactivate' : 'Reactivate' }))) return;
    try { await api(`/suppliers/${s.id}/status`, { method: 'POST', body: { active: !s.is_active } }); toast.success('Supplier updated'); reload(); } catch (e) { toast.error(e.message); }
  };
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <Link to="/suppliers" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200" aria-label="Back"><ArrowLeft className="size-5" /></Link>
          <div>
            <div className="flex items-center gap-2"><h1 className="text-xl font-bold">{s.name}</h1>{!s.is_active && <Badge>Inactive</Badge>}</div>
            <p className="text-sm text-slate-500"><span className="font-mono">{s.code}</span>{s.contact_person && ` · ${s.contact_person}`}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {can('purchases.manage') && s.is_active && <Button variant="secondary" icon={Plus} onClick={() => nav('/purchases/new')}>New purchase</Button>}
          {can('suppliers.manage') && <><Button variant="secondary" icon={Power} onClick={toggle}>{s.is_active ? 'Deactivate' : 'Reactivate'}</Button><Button icon={Pencil} onClick={() => setEdit(true)}>Edit</Button></>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Completed purchases" value={stats.completed} icon={Truck} tone="green" />
        <StatCard label="Pending" value={stats.pending} icon={Truck} tone="amber" />
        <StatCard label="Total purchased" value={money(stats.value)} icon={Building2} tone="blue" />
        <StatCard label="Medicines supplied" value={medicines.length} icon={Pill} tone="violet" />
      </div>
      <div className="grid gap-5 xl:grid-cols-3">
        <Card>
          <CardHeader title="Supplier details" icon={Building2} />
          <div className="p-5">
            <KeyValue cols={1} items={[['Supplier ID', s.code], ['Contact person', s.contact_person], ['Phone', s.phone], ['Email', s.email], ['Business address', s.address],
              ['GSTIN', s.gstin], ['Drug licence no.', s.drug_license_no], ['Products supplied', s.products_supplied], ['Notes', s.notes]]} />
          </div>
        </Card>
        <div className="min-w-0 space-y-5 xl:col-span-2">
          <Card>
            <CardHeader title="Purchase history" icon={Truck} />
            <Table rows={purchases} onRowClick={(p) => nav(`/purchases/${p.id}`)} columns={[
              { key: 'n', label: 'Purchase #', render: (p) => <span className="font-mono text-xs font-semibold">{p.purchase_no}</span> },
              { key: 'i', label: 'Invoice', render: (p) => p.supplier_invoice_no },
              { key: 'd', label: 'Date', render: (p) => date(p.invoice_date) },
              { key: 'c', label: 'Items', align: 'right', hideOn: 'sm', render: (p) => p.item_count },
              { key: 't', label: 'Total', align: 'right', render: (p) => money(p.total) },
              { key: 's', label: 'Status', render: (p) => <PurchaseStatus status={p.status} /> },
            ]} empty={<EmptyState icon={Truck} title="No purchases from this supplier yet" />} />
          </Card>
          <Card>
            <CardHeader title="Medicines supplied" icon={Pill} />
            <div className="flex flex-wrap gap-2 p-5">
              {medicines.map((m) => <Link key={m.id} to={`/medicines/${m.id}`} className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-brand-50 hover:text-brand-800">{m.name}</Link>)}
              {!medicines.length && <p className="text-sm text-slate-500">None linked yet.</p>}
            </div>
          </Card>
        </div>
      </div>
      <SupplierForm open={edit} onClose={() => setEdit(false)} supplier={s} onSaved={reload} />
    </div>
  );
}
