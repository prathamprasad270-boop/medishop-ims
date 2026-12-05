import { useEffect, useMemo, useState } from 'react';
import { BarChart3, FileDown, FileSpreadsheet, FileText } from 'lucide-react';
import { useFetch } from '../lib/app-state.jsx';
import { download } from '../lib/api.js';
import { money, int, date, dateTime, today, addDays, monthStart } from '../lib/format.js';
import { PageHeader, Card, Button, Input, Loading, ErrorState, EmptyState, useToast, cx } from '../components/ui.jsx';

function cell(v, type) {
  if (v === null || v === undefined || v === '') return '—';
  switch (type) {
    case 'money': return money(v);
    case 'int': return int(v);
    case 'signed': return v > 0 ? `+${v}` : v;
    case 'percent': return `${Number(v).toFixed(Number(v) % 1 ? 2 : 0)}%`;
    case 'date': return date(v);
    case 'month': return new Date(`${String(v).slice(0, 7)}-01T00:00:00`).toLocaleString('en-IN', { month: 'short', year: 'numeric' });
    case 'datetime': return dateTime(v);
    default: return String(v);
  }
}
const numeric = (t) => ['money', 'int', 'signed', 'percent'].includes(t);

function presets() {
  const t = today();
  const d = new Date(`${t}T00:00:00`);
  const dow = (d.getDay() + 6) % 7;
  const lmEnd = addDays(monthStart(), -1);
  const fyStartYear = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return [
    ['Today', t, t], ['This week', addDays(t, -dow), t], ['This month', monthStart(), t],
    ['Last month', lmEnd.slice(0, 8) + '01', lmEnd], ['Last 30 days', addDays(t, -29), t], ['Last 90 days', addDays(t, -89), t],
    ['This financial year', `${fyStartYear}-04-01`, t],
  ];
}

export default function Reports() {
  const toast = useToast();
  const { data: list, error: listErr } = useFetch('/reports');
  const [type, setType] = useState(null);
  const [range, setRange] = useState({ from: monthStart(), to: today() });
  useEffect(() => { if (list?.length && !type) setType(list[0].key); }, [list, type]);
  const def = list?.find((r) => r.key === type);
  const effRange = range;
  const selectType = (key) => {
    if (key === 'expiry') setRange({ from: today(), to: addDays(today(), 90) });
    else if (type === 'expiry') setRange({ from: monthStart(), to: today() });
    setType(key);
  };
  const { data: report, error, loading } = useFetch(type ? `/reports/${type}` : null, def?.dated ? effRange : null, { enabled: !!type, topics: ['inventory', 'sales', 'purchases'] });
  const groups = useMemo(() => {
    const g = {};
    (list || []).forEach((r) => { (g[r.group] ||= []).push(r); });
    return g;
  }, [list]);
  const exp = (format) => download(`/reports/${type}`, { format, ...(def?.dated ? effRange : {}) }).catch((e) => toast.error(e.message));

  if (listErr) return <ErrorState error={listErr} />;
  if (!list) return <Loading />;
  return (
    <div>
      <PageHeader title="Reports & Analytics" subtitle="Filter by date range and export to PDF or Excel" icon={BarChart3} />
      <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
        <Card className="h-fit p-2">
          {Object.entries(groups).map(([g, items]) => (
            <div key={g} className="mb-2">
              <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{g}</p>
              {items.map((r) => (
                <button key={r.key} onClick={() => selectType(r.key)} className={cx('flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm', type === r.key ? 'bg-brand-50 font-semibold text-brand-800' : 'text-slate-600 hover:bg-slate-50')}>
                  <FileText className="size-4 shrink-0 opacity-60" />{r.label}
                </button>
              ))}
            </div>
          ))}
        </Card>
        <div className="min-w-0 space-y-4">
          <Card className="p-4">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
              {def?.dated ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="text-xs font-semibold text-slate-600">{def.dateLabel || 'From'}<Input type="date" value={effRange.from} max={effRange.to} onChange={(e) => setRange({ ...effRange, from: e.target.value })} className="mt-1 w-40" /></label>
                    <label className="text-xs font-semibold text-slate-600">To<Input type="date" value={effRange.to} min={effRange.from} onChange={(e) => setRange({ ...effRange, to: e.target.value })} className="mt-1 w-40" /></label>
                  </div>
                  {def.key !== 'expiry' && (
                    <div className="flex flex-wrap gap-1">
                      {presets().map(([label, from, to]) => (
                        <button key={label} onClick={() => setRange({ from, to })} className={cx('rounded-full px-2.5 py-1 text-xs font-medium', range.from === from && range.to === to ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200')}>{label}</button>
                      ))}
                    </div>
                  )}
                </div>
              ) : <p className="text-sm text-slate-500">This report shows the current position (no date range).</p>}
              <div className="flex gap-2">
                <Button variant="secondary" icon={FileDown} onClick={() => exp('pdf')} disabled={!report}>PDF</Button>
                <Button variant="secondary" icon={FileSpreadsheet} onClick={() => exp('xlsx')} disabled={!report}>Excel</Button>
              </div>
            </div>
          </Card>
          <ErrorState error={error} />
          {loading && !report ? <Loading /> : report && (
            <Card className={cx(loading && 'opacity-60')}>
              <div className="border-b border-slate-100 px-5 py-4">
                <h2 className="text-base font-semibold">{report.title}</h2>
                <p className="text-xs text-slate-500">{report.from ? `${date(report.from)} – ${date(report.to)}` : 'As of now'}{report.note ? ` · ${report.note}` : ''}</p>
                {report.summary?.length > 0 && (
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {report.summary.map((s) => (
                      <div key={s.label} className="rounded-xl bg-mint-50/70 px-3 py-2 ring-1 ring-mint-100">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-mint-800/80">{s.label}</p>
                        <p className="text-lg font-bold tabular-nums text-slate-900">{cell(s.value, s.type)}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="max-h-[65vh] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-slate-50">
                    <tr>{report.columns.map((c) => <th key={c.key} className={cx('th', numeric(c.type) && 'text-right')}>{c.label}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.rows.map((r, i) => (
                      <tr key={i} className="hover:bg-slate-50/70">
                        {report.columns.map((c) => <td key={c.key} className={cx('td py-2', numeric(c.type) && 'text-right tabular-nums', ['date', 'datetime', 'month'].includes(c.type) && 'whitespace-nowrap', c.type === 'signed' && (r[c.key] > 0 ? 'text-mint-700' : 'text-red-600'))}>{cell(r[c.key], c.type)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!report.rows.length && <EmptyState title="No records for this selection" />}
              </div>
              <div className="border-t border-slate-100 px-5 py-2 text-xs text-slate-500">{report.rows.length} row(s)</div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
