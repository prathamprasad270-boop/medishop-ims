import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Pill, Plus, Download, Filter, X } from 'lucide-react';
import { useAuth, useFetch, useDebounced } from '../lib/app-state.jsx';
import { download } from '../lib/api.js';
import { money, int, date } from '../lib/format.js';
import { PageHeader, Card, Button, SearchInput, Select, Table, Pagination, StockBadge, ScheduleBadge, Badge, ErrorState, Loading, EmptyState, useToast, Checkbox } from '../components/ui.jsx';
import MedicineForm from './MedicineForm.jsx';

export default function Medicines() {
  const { can } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const dq = useDebounced(q);
  const [filters, setFilters] = useState({
    category: params.get('category') || '', manufacturer: '', stock: params.get('stock') || '', inactive: false,
  });
  const [sort, setSort] = useState({ key: params.get('sort') || 'name', dir: params.get('dir') || 'asc' });
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(params.get('new') === '1');
  useEffect(() => setPage(1), [dq, filters, sort]);

  const query = { q: dq, category: filters.category, manufacturer: filters.manufacturer, stock: filters.stock, include_inactive: filters.inactive ? '1' : '', sort: sort.key, dir: sort.dir, page, pageSize: 25 };
  const { data, error, loading, reload } = useFetch('/medicines', query, { topics: ['inventory'] });
  const { data: meta } = useFetch('/medicines/meta', null, { topics: ['inventory'] });
  const { data: pub } = useFetch('/settings/public');
  const activeFilters = [filters.category, filters.manufacturer, filters.stock, filters.inactive].filter(Boolean).length;

  const columns = [
    { key: 'code', label: 'ID', sortKey: 'code', className: 'font-mono text-xs text-slate-500', hideOn: 'md' },
    {
      key: 'name', label: 'Medicine', sortKey: 'name', render: (m) => (
        <div className="min-w-[180px]">
          <p className="font-semibold text-slate-800">{m.name} {!m.is_active && <Badge tone="slate">Inactive</Badge>}</p>
          <p className="text-xs text-slate-500">{[m.generic_name, m.strength, m.pack_size].filter(Boolean).join(' · ')}</p>
        </div>
      ),
    },
    { key: 'category', label: 'Category', sortKey: 'category', hideOn: 'lg', render: (m) => <span className="text-slate-600">{m.category}</span> },
    { key: 'manufacturer', label: 'Manufacturer', hideOn: 'xl', render: (m) => <span className="text-slate-600">{m.manufacturer || '—'}</span> },
    { key: 'schedule', label: 'Sch.', hideOn: 'lg', render: (m) => <ScheduleBadge schedule={m.schedule} /> },
    { key: 'price', label: 'MRP', sortKey: 'price', align: 'right', render: (m) => money(m.selling_price) },
    { key: 'available', label: 'Stock', sortKey: 'quantity', align: 'right', render: (m) => <span className="font-semibold">{int(m.available)}</span> },
    { key: 'status', label: 'Status', render: (m) => <StockBadge status={m.stock_status} /> },
    { key: 'expiry', label: 'Next expiry', sortKey: 'expiry', hideOn: 'md', render: (m) => <span className="whitespace-nowrap text-slate-600">{m.next_expiry ? date(m.next_expiry) : '—'}</span> },
    { key: 'loc', label: 'Location', hideOn: 'xl', render: (m) => <span className="text-xs text-slate-500">{m.storage_location || '—'}</span> },
  ];

  return (
    <div>
      <PageHeader title="Medicine Inventory" subtitle="Master list of medicines with live stock across all batches" icon={Pill}
        actions={<>
          {can('reports.view', 'reports.financial') && <Button variant="secondary" icon={Download} onClick={() => download('/reports/stock', { format: 'xlsx' }).catch((e) => toast.error(e.message))}>Export</Button>}
          {can('inventory.manage') && <Button icon={Plus} onClick={() => setFormOpen(true)}>Add medicine</Button>}
        </>} />

      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center">
          <SearchInput value={q} onChange={setQ} placeholder="Search by name, generic, ID, barcode or batch…" className="lg:max-w-sm lg:flex-1" />
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <Select value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })} className="sm:w-48" aria-label="Category">
              <option value="">All categories</option>{meta?.categories.map((c) => <option key={c}>{c}</option>)}
            </Select>
            <Select value={filters.manufacturer} onChange={(e) => setFilters({ ...filters, manufacturer: e.target.value })} className="sm:w-48" aria-label="Manufacturer">
              <option value="">All manufacturers</option>{meta?.manufacturers.map((c) => <option key={c}>{c}</option>)}
            </Select>
            <Select value={filters.stock} onChange={(e) => setFilters({ ...filters, stock: e.target.value })} className="sm:w-40" aria-label="Stock status">
              <option value="">Any stock</option><option value="ok">In stock</option><option value="low">Low stock</option><option value="out">Out of stock</option><option value="attention">Low + out</option>
            </Select>
            <Select value={`${sort.key}:${sort.dir}`} onChange={(e) => { const [key, dir] = e.target.value.split(':'); setSort({ key, dir }); }} className="sm:w-48" aria-label="Sort">
              <option value="name:asc">Name A–Z</option><option value="price:asc">Price: low to high</option><option value="price:desc">Price: high to low</option>
              <option value="quantity:asc">Quantity: low to high</option><option value="quantity:desc">Quantity: high to low</option>
              <option value="expiry:asc">Expiry: soonest first</option><option value="created:desc">Recently added</option>
            </Select>
            <div className="col-span-2 flex items-center gap-3 sm:col-span-1">
              <Checkbox label="Show inactive" checked={filters.inactive} onChange={(v) => setFilters({ ...filters, inactive: v })} />
              {activeFilters > 0 && <Button variant="ghost" size="sm" icon={X} onClick={() => { setFilters({ category: '', manufacturer: '', stock: '', inactive: false }); setParams({}); }}>Clear ({activeFilters})</Button>}
            </div>
          </div>
        </div>
        <ErrorState error={error} onRetry={reload} />
        {loading && !data ? <Loading /> : data && (
          <>
            <Table columns={columns} rows={data.rows} sort={sort} onSort={setSort} onRowClick={(m) => nav(`/medicines/${m.id}`)}
              rowClassName={(m) => (!m.is_active ? 'opacity-60' : '')}
              empty={<EmptyState icon={Filter} title="No medicines match" action={can('inventory.manage') && <Button icon={Plus} onClick={() => setFormOpen(true)}>Add medicine</Button>}>Try a different search or clear the filters.</EmptyState>} />
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={setPage} />
          </>
        )}
      </Card>

      <MedicineForm open={formOpen} onClose={() => { setFormOpen(false); if (params.get('new')) setParams({}); }}
        defaults={{ gst: pub?.tax?.default_gst_rate, minStock: pub?.alerts?.default_min_stock }} onSaved={(m) => nav(`/medicines/${m.id}`)} />
    </div>
  );
}
