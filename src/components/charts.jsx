// Dashboard charts (Recharts). Palette validated with the dataviz checker:
// series-1 #257de0 (blue) + series-2 #00b894 (aqua); aqua is <3:1 on white, so every
// multi-series chart carries a legend, direct end labels and a table view.
import { useState } from 'react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, LineChart, Line, Legend, LabelList, Cell,
} from 'recharts';
import { Table2, BarChart3 } from 'lucide-react';
import { compactMoney, money, int, date } from '../lib/format.js';
import { Card, CardHeader, IconButton } from './ui.jsx';

const C = {
  s1: '#257de0', s2: '#00b894', grid: '#eef2f7', axis: '#94a3b8', text: '#475569',
  good: '#0aac23', warning: '#fbb315', critical: '#dc3c3d',
};
const axisProps = { stroke: C.axis, tick: { fill: C.text, fontSize: 11 }, tickLine: false, axisLine: false };

function TooltipBox({ active, payload, label, labelFmt, valueFmt }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-semibold text-slate-700">{labelFmt ? labelFmt(label, payload[0]?.payload) : label}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="flex items-center gap-2 text-slate-600">
          <span className="inline-block size-2 rounded-full" style={{ background: p.color || p.payload?.fill }} />
          <span>{p.name}</span><span className="ml-auto pl-3 font-semibold tabular-nums text-slate-800">{valueFmt ? valueFmt(p.value) : p.value}</span>
        </p>
      ))}
    </div>
  );
}

export function ChartCard({ title, subtitle, icon, table, children, height = 260, action }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} icon={icon}
        action={<div className="flex items-center gap-1">{action}{table && <IconButton icon={asTable ? BarChart3 : Table2} label={asTable ? 'Show chart' : 'Show as table'} onClick={() => setAsTable((v) => !v)} />}</div>} />
      <div className="px-3 pb-3 pt-2" style={{ minHeight: height }}>
        {asTable && table ? (
          <div className="max-h-[300px] overflow-auto px-2">
            <table className="w-full text-sm">
              <thead><tr>{table.columns.map((c) => <th key={c.key} className={`th ${c.right ? 'text-right' : ''}`}>{c.label}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {table.rows.map((r, i) => <tr key={i}>{table.columns.map((c) => <td key={c.key} className={`td py-1.5 ${c.right ? 'text-right tabular-nums' : ''}`}>{c.fmt ? c.fmt(r[c.key], r) : r[c.key]}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
        ) : <div style={{ height }}>{children}</div>}
      </div>
    </Card>
  );
}

const dayLabel = (d) => { const [, m, dd] = String(d).split('-'); return `${Number(dd)}/${Number(m)}`; };
const monthLabel = (m) => new Date(`${m}-01T00:00:00`).toLocaleString('en-IN', { month: 'short' });

export function DailySalesChart({ data }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 18, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%">
        <CartesianGrid vertical={false} stroke={C.grid} />
        <XAxis dataKey="day" tickFormatter={dayLabel} {...axisProps} interval="preserveStartEnd" minTickGap={8} />
        <YAxis tickFormatter={compactMoney} {...axisProps} width={54} />
        <Tooltip cursor={{ fill: 'rgba(37,125,224,0.08)' }} content={<TooltipBox labelFmt={(l, p) => `${date(l)} · ${p?.invoices ?? 0} invoices`} valueFmt={money} />} />
        <Bar isAnimationActive={false} dataKey="total" name="Sales" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={28}>
          <LabelList dataKey="total" position="top" content={({ x, y, width, value, index }) =>
            index === data.length - 1 && value > 0 ? <text x={x + width / 2} y={y - 6} textAnchor="middle" fontSize={11} fontWeight={600} fill={C.text}>{compactMoney(value)}</text> : null} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function MonthlyRevenueChart({ data }) {
  const last = data.length - 1;
  const endLabel = (color) => ({ x, y, index, value }) =>
    index === last ? <text x={x + 6} y={y + 4} fontSize={11} fontWeight={600} fill={C.text}>{compactMoney(value)}</text> : null;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 12, right: 48, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={C.grid} />
        <XAxis dataKey="month" tickFormatter={monthLabel} {...axisProps} />
        <YAxis tickFormatter={compactMoney} {...axisProps} width={54} />
        <Tooltip content={<TooltipBox labelFmt={(m) => new Date(`${m}-01T00:00:00`).toLocaleString('en-IN', { month: 'long', year: 'numeric' })} valueFmt={money} />} />
        <Legend verticalAlign="top" align="right" height={26} iconType="plainline" wrapperStyle={{ fontSize: 12, color: C.text }} />
        <Line isAnimationActive={false} type="linear" dataKey="revenue" name="Revenue (incl. GST)" stroke={C.s1} strokeWidth={2} dot={{ r: 3, strokeWidth: 2, fill: '#fff' }} activeDot={{ r: 5 }}>
          <LabelList content={endLabel(C.s1)} />
        </Line>
        <Line isAnimationActive={false} type="linear" dataKey="profit" name="Gross profit" stroke={C.s2} strokeWidth={2} dot={{ r: 3, strokeWidth: 2, fill: '#fff' }} activeDot={{ r: 5 }}>
          <LabelList content={endLabel(C.s2)} />
        </Line>
      </LineChart>
    </ResponsiveContainer>
  );
}

export function StockAvailabilityChart({ stock, expiredBatches }) {
  const data = [
    { label: 'In stock', value: stock.ok, fill: C.good },
    { label: 'Low stock', value: stock.low, fill: C.warning },
    { label: 'Out of stock', value: stock.out, fill: C.critical },
  ];
  return (
    <div className="flex h-full flex-col">
      <div className="flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 40, left: 8, bottom: 4 }} barCategoryGap="28%">
            <XAxis type="number" hide allowDecimals={false} />
            <YAxis type="category" dataKey="label" {...axisProps} width={86} />
            <Tooltip cursor={{ fill: 'rgba(148,163,184,0.12)' }} content={<TooltipBox valueFmt={(v) => `${int(v)} medicines`} />} />
            <Bar isAnimationActive={false} dataKey="value" name="Medicines" radius={[0, 4, 4, 0]} maxBarSize={30}>
              {data.map((d) => <Cell key={d.label} fill={d.fill} />)}
              <LabelList dataKey="value" position="right" fontSize={12} fontWeight={600} fill={C.text} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="px-3 text-xs text-slate-500">{int(stock.medicines)} active medicines · {int(stock.units)} sellable units · {int(expiredBatches)} expired batch(es) held separately</p>
    </div>
  );
}

export function CategoryChart({ data }) {
  const rows = data.slice(0, 8);
  const rest = data.slice(8);
  if (rest.length) rows.push({ category: `Other (${rest.length})`, medicines: rest.reduce((s, r) => s + r.medicines, 0), units: rest.reduce((s, r) => s + r.units, 0) });
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 36, left: 8, bottom: 0 }} barCategoryGap="22%">
        <XAxis type="number" hide allowDecimals={false} />
        <YAxis type="category" dataKey="category" {...axisProps} width={150} tickFormatter={(v) => (v.length > 22 ? v.slice(0, 21) + '…' : v)} />
        <Tooltip cursor={{ fill: 'rgba(37,125,224,0.08)' }} content={<TooltipBox valueFmt={(v) => int(v)} labelFmt={(l, p) => `${l} · ${int(p?.units)} units in stock`} />} />
        <Bar isAnimationActive={false} dataKey="medicines" name="Medicines" fill={C.s1} radius={[0, 4, 4, 0]} maxBarSize={18}>
          <LabelList dataKey="medicines" position="right" fontSize={11} fontWeight={600} fill={C.text} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
