import { Link, useNavigate } from 'react-router-dom';
import {
  Pill, Boxes, AlertTriangle, CalendarClock, XCircle, IndianRupee, CalendarDays, Building2, TrendingUp, PieChart, Activity,
  ReceiptText, Sparkles, Bell, Plus, Truck, ArrowRight, ArrowUpRight, ArrowDownRight,
} from 'lucide-react';
import { useAuth, useFetch } from '../lib/app-state.jsx';
import { money, money0, int, relTime, date, dateTime, MOVEMENT_LABELS, PAYMENT_LABELS } from '../lib/format.js';
import { Card, CardHeader, StatCard, Loading, ErrorState, Badge, Button, EmptyState, cx } from '../components/ui.jsx';
import { ChartCard, DailySalesChart, MonthlyRevenueChart, StockAvailabilityChart, CategoryChart } from '../components/charts.jsx';
import { SEVERITY_ICON, SEVERITY_TONE } from '../components/Layout.jsx';

function Delta({ now, before, label }) {
  if (!before) return <span className="text-slate-400">{label}</span>;
  const pct = ((now - before) / before) * 100;
  const up = pct >= 0;
  return (
    <span className={cx('inline-flex items-center gap-0.5 font-medium', up ? 'text-mint-700' : 'text-red-600')}>
      {up ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}{Math.abs(pct).toFixed(0)}% <span className="font-normal text-slate-400">&nbsp;{label}</span>
    </span>
  );
}

export default function Dashboard() {
  const { user, can } = useAuth();
  const nav = useNavigate();
  const { data: d, error, loading, reload } = useFetch('/dashboard', null, { topics: ['inventory', 'sales', 'purchases', 'suppliers', 'notifications', 'settings'] });
  if (loading && !d) return <Loading />;
  if (error && !d) return <ErrorState error={error} onRetry={reload} />;
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">{greet}, {user.name.split(' ')[0]}</h1>
          <p className="text-sm text-slate-500">Here's your pharmacy at a glance for {date(d.today)}.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can('purchases.manage') && <Button variant="secondary" icon={Truck} onClick={() => nav('/purchases/new')}>New purchase</Button>}
          {can('inventory.manage') && <Button variant="secondary" icon={Plus} onClick={() => nav('/medicines?new=1')}>Add medicine</Button>}
          {can('sales.create') && <Button icon={ReceiptText} onClick={() => nav('/sales/new')}>New bill</Button>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {d.financial && <>
          <StatCard label="Today's sales" value={money0(d.sales.today)} icon={IndianRupee} tone="green"
            sub={<><span>{d.sales.today_count} invoices · </span><Delta now={d.sales.today} before={d.sales.yesterday} label="vs yesterday" /></>} onClick={() => nav('/sales')} />
          <StatCard label="This month" value={money0(d.sales.month)} icon={CalendarDays} tone="blue"
            sub={<><span>{d.sales.month_count} invoices · </span><Delta now={d.sales.month} before={d.sales.last_month_to_date} label="vs last month" /></>} onClick={() => nav('/reports')} />
        </>}
        <StatCard label="Medicines" value={int(d.stock.medicines)} icon={Pill} tone="blue" sub="Active in inventory" onClick={can('inventory.view') ? () => nav('/medicines') : undefined} />
        <StatCard label="Available stock" value={int(d.stock.units)} icon={Boxes} tone="violet" sub={d.financial ? `Value ${money0(d.stock.value)} at cost` : 'Sellable units'} onClick={can('stock.view') ? () => nav('/stock') : undefined} />
        <StatCard label="Low / out of stock" value={<span>{d.stock.low}<span className="text-base text-slate-400"> / </span><span className="text-red-600">{d.stock.out}</span></span>} icon={AlertTriangle} tone="amber"
          sub="At or below minimum level" onClick={can('stock.view') ? () => nav('/stock?status=attention') : undefined} />
        <StatCard label="Nearing expiry" value={int(d.expiry.near_batches)} icon={CalendarClock} tone="amber" sub={`Batches within ${d.expiry.near_days} days · ${int(d.expiry.near_units)} units`} onClick={can('expiry.view') ? () => nav('/expiry') : undefined} />
        <StatCard label="Expired stock" value={int(d.expiry.expired_units)} icon={XCircle} tone="red" sub={`${d.expiry.expired_batches} batches${d.financial ? ` · ${money0(d.expiry.expired_value)}` : ''} — blocked from sale`} onClick={can('expiry.view') ? () => nav('/expiry?tab=expired') : undefined} />
        <StatCard label="Suppliers" value={int(d.suppliers)} icon={Building2} tone="slate" sub={`${d.pendingPurchases} purchase(s) awaiting verification`} onClick={can('suppliers.view') ? () => nav('/suppliers') : undefined} />
      </div>

      {d.financial && (
        <div className="grid gap-5 [&>*]:min-w-0 xl:grid-cols-2">
          <ChartCard title="Daily sales" subtitle="Last 14 days, completed invoices" icon={TrendingUp}
            table={{ columns: [{ key: 'day', label: 'Date', fmt: date }, { key: 'invoices', label: 'Invoices', right: true }, { key: 'total', label: 'Sales', right: true, fmt: money }], rows: d.dailySales }}>
            <DailySalesChart data={d.dailySales} />
          </ChartCard>
          <ChartCard title="Monthly revenue" subtitle="Last 12 months · revenue vs gross profit" icon={IndianRupee}
            table={{ columns: [{ key: 'month', label: 'Month' }, { key: 'revenue', label: 'Revenue', right: true, fmt: money }, { key: 'profit', label: 'Gross profit', right: true, fmt: money }], rows: d.monthlyRevenue }}>
            <MonthlyRevenueChart data={d.monthlyRevenue} />
          </ChartCard>
        </div>
      )}

      <div className="grid gap-5 [&>*]:min-w-0 xl:grid-cols-3">
        <ChartCard title="Stock availability" subtitle="Active medicines by stock status" icon={Activity} height={220}
          table={{ columns: [{ key: 'k', label: 'Status' }, { key: 'v', label: 'Medicines', right: true }], rows: [{ k: 'In stock', v: d.stock.ok }, { k: 'Low stock', v: d.stock.low }, { k: 'Out of stock', v: d.stock.out }] }}>
          <StockAvailabilityChart stock={d.stock} expiredBatches={d.expiry.expired_batches} />
        </ChartCard>
        <div className="min-w-0 xl:col-span-2">
          <ChartCard title="Medicine category distribution" subtitle="Number of active medicines per category" icon={PieChart} height={Math.max(220, Math.min(d.categories.length, 9) * 30)}
            table={{ columns: [{ key: 'category', label: 'Category' }, { key: 'medicines', label: 'Medicines', right: true }, { key: 'units', label: 'Units in stock', right: true, fmt: int }], rows: d.categories }}>
            <CategoryChart data={d.categories} />
          </ChartCard>
        </div>
      </div>

      <div className="grid gap-5 [&>*]:min-w-0 xl:grid-cols-3">
        <Card className="xl:col-span-1">
          <CardHeader title="Alerts" subtitle="Stock and expiry issues needing attention" icon={Bell} action={<Link to="/notifications" className="link text-xs">View all</Link>} />
          <div className="divide-y divide-slate-100">
            {d.alerts.map((n) => {
              const Icon = SEVERITY_ICON[n.severity];
              return (
                <Link key={n.id} to={n.link || '/notifications'} className="flex gap-3 px-5 py-3 hover:bg-slate-50">
                  <span className={cx('flex size-8 shrink-0 items-center justify-center rounded-lg', SEVERITY_TONE[n.severity])}><Icon className="size-4" /></span>
                  <span className="min-w-0"><span className="block text-sm font-semibold text-slate-800">{n.title}</span><span className="line-clamp-2 text-xs text-slate-600">{n.message}</span></span>
                </Link>
              );
            })}
            {!d.alerts.length && <EmptyState icon={Sparkles} title="No open alerts">Stock and expiry are all in good shape.</EmptyState>}
          </div>
        </Card>

        <Card>
          <CardHeader title="Recent transactions" subtitle={d.financial ? 'Latest invoices' : 'Latest stock movements'} icon={ReceiptText}
            action={<Link to={d.financial ? '/sales' : '/stock'} className="link text-xs">View all</Link>} />
          <div className="divide-y divide-slate-100">
            {d.financial ? d.recentSales.map((s) => (
              <Link key={s.id} to={`/invoice/${s.id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-slate-50">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-800">{s.invoice_no}</p>
                  <p className="truncate text-xs text-slate-500">{s.customer_name || 'Walk-in'} · {s.lines} item(s) · {PAYMENT_LABELS[s.payment_method]} · {relTime(s.created_at)}</p>
                </div>
                <div className="text-right">
                  <p className={cx('text-sm font-semibold tabular-nums', s.status === 'cancelled' ? 'text-slate-400 line-through' : 'text-slate-900')}>{money(s.grand_total)}</p>
                  {s.status === 'cancelled' && <Badge tone="red">Cancelled</Badge>}
                </div>
              </Link>
            )) : d.recentMovements.map((m) => (
              <div key={m.id} className="flex items-center gap-3 px-5 py-2.5">
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{m.medicine_name}</p><p className="truncate text-xs text-slate-500">{MOVEMENT_LABELS[m.type]} · batch {m.batch_no} · {relTime(m.created_at)}</p></div>
                <span className={cx('text-sm font-semibold tabular-nums', m.quantity > 0 ? 'text-mint-700' : 'text-red-600')}>{m.quantity > 0 ? '+' : ''}{m.quantity}</span>
              </div>
            ))}
            {d.financial && !d.recentSales.length && <EmptyState title="No sales yet" />}
          </div>
        </Card>

        <Card>
          <CardHeader title="Recently added medicines" icon={Pill} action={can('inventory.view') && <Link to="/medicines?sort=created&dir=desc" className="link text-xs">View all</Link>} />
          <div className="divide-y divide-slate-100">
            {d.recentMedicines.map((m) => (
              <Link key={m.id} to={`/medicines/${m.id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-slate-50">
                <span className="flex size-8 items-center justify-center rounded-lg bg-mint-50 text-mint-700"><Pill className="size-4" /></span>
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-slate-800">{m.name}</p><p className="truncate text-xs text-slate-500">{m.code} · {m.category} · added {relTime(m.created_at)}</p></div>
                <span className="text-xs tabular-nums text-slate-500">{int(m.available)} in stock</span>
              </Link>
            ))}
          </div>
          {d.financial && d.recentMovements.length > 0 && (
            <>
              <div className="border-t border-slate-100 px-5 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Latest stock movements</div>
              <div className="px-5 pb-3">
                {d.recentMovements.slice(0, 4).map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-2 py-1 text-xs">
                    <span className="truncate text-slate-600">{MOVEMENT_LABELS[m.type]} · {m.medicine_name}</span>
                    <span className={cx('font-semibold tabular-nums', m.quantity > 0 ? 'text-mint-700' : 'text-red-600')}>{m.quantity > 0 ? '+' : ''}{m.quantity}</span>
                  </div>
                ))}
                <Link to="/stock?tab=history" className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">Stock history <ArrowRight className="size-3" /></Link>
              </div>
            </>
          )}
        </Card>
      </div>
      <p className="text-center text-[11px] text-slate-400">Updated {dateTime(new Date())} · figures refresh automatically when stock or sales change</p>
    </div>
  );
}
