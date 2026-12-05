import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ReceiptText, Search, Trash2, Banknote, Smartphone, CreditCard, AlertTriangle, ShieldAlert, ScanBarcode, CheckCircle2, ArrowLeft, Minus, Plus } from 'lucide-react';
import { api } from '../lib/api.js';
import { useDebounced } from '../lib/app-state.jsx';
import { money, date } from '../lib/format.js';
import { PageHeader, Card, CardHeader, Button, Field, Input, Alert, ScheduleBadge, Badge, EmptyState, useToast, cx, Spinner } from '../components/ui.jsx';

function ProductSearch({ onAdd }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const dq = useDebounced(q, 150);
  const box = useRef(null);
  useEffect(() => {
    if (!dq.trim()) { setResults([]); return; }
    let cancel = false;
    setLoading(true);
    api('/sales/products', { query: { q: dq } }).then((r) => { if (!cancel) { setResults(r); setActive(0); } }).finally(() => !cancel && setLoading(false));
    return () => { cancel = true; };
  }, [dq]);
  useEffect(() => {
    const h = (e) => !box.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const add = (p) => {
    if (p.sellable <= 0) return;
    onAdd(p);
    setQ(''); setResults([]); setOpen(false);
    box.current?.querySelector('input')?.focus();
  };
  return (
    <div ref={box} className="relative">
      <ScanBarcode className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-brand-600" />
      <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          if (e.key === 'Enter') { e.preventDefault(); const p = results.find((r) => r.barcode === q.trim()) || results[active]; if (p) add(p); }
        }}
        placeholder="Scan barcode or type medicine name, generic or ID…"
        className="h-12 w-full rounded-xl border-2 border-brand-200 bg-white pl-11 pr-10 text-base focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-100" />
      {loading && <Spinner className="absolute right-3.5 top-3.5" />}
      {open && q.trim() && (
        <div className="absolute left-0 right-0 top-14 z-30 max-h-[60vh] overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-xl">
          {!loading && !results.length && <p className="px-4 py-6 text-center text-sm text-slate-500">No active medicine matches “{q}”</p>}
          {results.map((p, i) => (
            <button key={p.id} type="button" disabled={p.sellable <= 0} onMouseEnter={() => setActive(i)} onClick={() => add(p)}
              className={cx('flex w-full items-center gap-3 px-4 py-2.5 text-left disabled:cursor-not-allowed disabled:opacity-60', i === active && 'bg-brand-50')}>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 truncate text-sm font-semibold text-slate-800">{p.name} <ScheduleBadge schedule={p.schedule} /></p>
                <p className="truncate text-xs text-slate-500">{p.code} · {[p.generic_name, p.strength, p.pack_size].filter(Boolean).join(' · ')}{p.storage_location ? ` · ${p.storage_location}` : ''}</p>
              </div>
              <div className="text-right">
                {p.sellable > 0 ? <>
                  <p className="text-sm font-semibold tabular-nums">{money(p.next_price)}</p>
                  <p className="text-xs text-mint-700">{p.sellable} available · exp {date(p.next_expiry)}</p>
                </> : <Badge tone="red">{p.blocked_qty > 0 ? `Only expired stock (${p.blocked_qty})` : 'Out of stock'}</Badge>}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const PAY = [['cash', 'Cash', Banknote], ['upi', 'UPI', Smartphone], ['card', 'Card', CreditCard]];

export default function Billing() {
  const nav = useNavigate();
  const toast = useToast();
  const [cart, setCart] = useState([]); // { medicine_id, name, schedule, quantity, discount_percent, sellable }
  const [quote, setQuote] = useState(null);
  const [quoting, setQuoting] = useState(false);
  const [cust, setCust] = useState({ customer_name: '', customer_phone: '', doctor_name: '', prescription_ref: '', notes: '' });
  const [pay, setPay] = useState('cash');
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);

  const cartKey = JSON.stringify(cart.map((c) => [c.medicine_id, c.quantity, c.discount_percent]));
  useEffect(() => {
    if (!cart.length) { setQuote(null); return; }
    const valid = cart.filter((c) => Number(c.quantity) > 0);
    if (!valid.length) return;
    let cancel = false;
    setQuoting(true);
    const t = setTimeout(() => {
      api('/sales/quote', { method: 'POST', body: { items: valid.map((c) => ({ medicine_id: c.medicine_id, quantity: Number(c.quantity), discount_percent: Number(c.discount_percent) || 0 })) } })
        .then((q) => !cancel && setQuote(q)).catch((e) => !cancel && setFormError(e.message)).finally(() => !cancel && setQuoting(false));
    }, 200);
    return () => { cancel = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartKey]);

  const add = (p) => {
    setFormError(null);
    setCart((c) => {
      const ex = c.find((x) => x.medicine_id === p.id);
      if (ex) return c.map((x) => (x.medicine_id === p.id ? { ...x, quantity: Number(x.quantity) + 1 } : x));
      return [...c, { medicine_id: p.id, name: p.name, code: p.code, schedule: p.schedule, quantity: 1, discount_percent: 0, sellable: p.sellable, gst: p.gst_rate }];
    });
  };
  const update = (id, patch) => setCart((c) => c.map((x) => (x.medicine_id === id ? { ...x, ...patch } : x)));
  const remove = (id) => setCart((c) => c.filter((x) => x.medicine_id !== id));

  const linesByMed = useMemo(() => {
    const m = new Map();
    quote?.lines.forEach((l) => { if (!m.has(l.medicine_id)) m.set(l.medicine_id, []); m.get(l.medicine_id).push(l); });
    return m;
  }, [quote]);
  const problemByMed = useMemo(() => new Map((quote?.problems || []).map((p) => [p.medicine_id, p.message])), [quote]);
  const t = quote?.totals;
  const needsRx = quote?.needs_prescription;
  const canSubmit = cart.length && quote && !quote.problems.length && !quoting && cart.every((c) => Number(c.quantity) > 0);

  const submit = async () => {
    setErrors({}); setFormError(null);
    if (needsRx && (!cust.customer_name.trim() || !cust.doctor_name.trim())) {
      setErrors({ customer_name: !cust.customer_name.trim() ? 'Required for scheduled drugs' : undefined, doctor_name: !cust.doctor_name.trim() ? 'Required for scheduled drugs' : undefined });
      return;
    }
    setSubmitting(true);
    try {
      const sale = await api('/sales', { method: 'POST', body: { items: cart.map((c) => ({ medicine_id: c.medicine_id, quantity: Number(c.quantity), discount_percent: Number(c.discount_percent) || 0 })), payment_method: pay, ...cust } });
      toast.success(`Invoice ${sale.invoice_no} created`);
      nav(`/invoice/${sale.id}?new=1`);
    } catch (e) {
      setErrors(e.details?.fields || {});
      setFormError(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <PageHeader title="New bill" subtitle="Stock is deducted automatically from the earliest-expiring sellable batch" icon={ReceiptText}
        actions={<Link to="/sales"><Button variant="secondary" icon={ArrowLeft}>Sales history</Button></Link>} />
      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <ProductSearch onAdd={add} />
          {formError && <Alert tone="red">{formError}</Alert>}
          <Card>
            <CardHeader title={`Items (${cart.length})`} subtitle={quote ? `Max discount ${quote.max_discount_percent}% · prices ${quote.prices_include_gst ? 'include' : 'exclude'} GST` : 'Search above to add medicines'} />
            {!cart.length ? <EmptyState icon={Search} title="No items yet">Scan a barcode or search for a medicine to start the bill.</EmptyState> : (
              <div className="divide-y divide-slate-100">
                {cart.map((c) => {
                  const lines = linesByMed.get(c.medicine_id) || [];
                  const problem = problemByMed.get(c.medicine_id);
                  const total = lines.reduce((s, l) => s + l.line_total, 0);
                  return (
                    <div key={c.medicine_id} className={cx('px-4 py-3 sm:px-5', problem && 'bg-red-50/50')}>
                      <div className="flex flex-wrap items-start gap-3">
                        <div className="min-w-[180px] flex-1">
                          <p className="flex items-center gap-2 font-semibold text-slate-800">{c.name} <ScheduleBadge schedule={c.schedule} /></p>
                          <p className="text-xs text-slate-500">{c.code} · GST {c.gst}%</p>
                          {lines.map((l) => (
                            <p key={l.batch_id} className="mt-0.5 text-xs text-slate-500">
                              Batch <span className="font-mono font-semibold text-slate-700">{l.batch_no}</span> · exp {date(l.expiry_date)} · {l.quantity} × {money(l.unit_price)}
                            </p>
                          ))}
                          {problem && <p className="mt-1 flex items-center gap-1 text-xs font-medium text-red-700"><AlertTriangle className="size-3.5" />{problem}</p>}
                        </div>
                        <div className="flex items-center gap-1">
                          <button type="button" className="flex size-8 items-center justify-center rounded-lg border border-slate-300 hover:bg-slate-50" onClick={() => update(c.medicine_id, { quantity: Math.max(1, Number(c.quantity) - 1) })} aria-label="Decrease"><Minus className="size-3.5" /></button>
                          <input type="number" min="1" value={c.quantity} onChange={(e) => update(c.medicine_id, { quantity: e.target.value })} className="input h-8 w-16 text-center" aria-label="Quantity" />
                          <button type="button" className="flex size-8 items-center justify-center rounded-lg border border-slate-300 hover:bg-slate-50" onClick={() => update(c.medicine_id, { quantity: Number(c.quantity) + 1 })} aria-label="Increase"><Plus className="size-3.5" /></button>
                        </div>
                        <label className="flex items-center gap-1 text-xs text-slate-500">Disc %
                          <input type="number" min="0" max={quote?.max_discount_percent ?? 100} step="0.5" value={c.discount_percent} onChange={(e) => update(c.medicine_id, { discount_percent: e.target.value })} className="input h-8 w-16 text-center" />
                        </label>
                        <p className="w-24 text-right text-sm font-bold tabular-nums">{lines.length ? money(total) : '—'}</p>
                        <button type="button" onClick={() => remove(c.medicine_id)} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove ${c.name}`}><Trash2 className="size-4" /></button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="p-5">
            <h3 className="mb-3 text-sm font-semibold">Patient / customer</h3>
            {needsRx && <Alert tone="amber" icon={ShieldAlert} className="mb-3">Contains Schedule {quote.prescription_schedules.join('/')} medicine — patient name and prescribing doctor are required.</Alert>}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Name" required={needsRx} error={errors.customer_name} className="col-span-2"><Input value={cust.customer_name} onChange={(e) => setCust({ ...cust, customer_name: e.target.value })} placeholder="Walk-in customer" /></Field>
              <Field label="Phone" error={errors.customer_phone}><Input value={cust.customer_phone} onChange={(e) => setCust({ ...cust, customer_phone: e.target.value })} inputMode="tel" /></Field>
              <Field label="Rx reference"><Input value={cust.prescription_ref} onChange={(e) => setCust({ ...cust, prescription_ref: e.target.value })} /></Field>
              <Field label="Prescribing doctor" required={needsRx} error={errors.doctor_name} className="col-span-2"><Input value={cust.doctor_name} onChange={(e) => setCust({ ...cust, doctor_name: e.target.value })} placeholder="Dr." /></Field>
            </div>
          </Card>

          <Card className="p-5">
            <h3 className="mb-3 text-sm font-semibold">Payment method</h3>
            <div className="grid grid-cols-3 gap-2">
              {PAY.map(([k, label, Icon]) => (
                <button key={k} type="button" onClick={() => setPay(k)} aria-pressed={pay === k}
                  className={cx('flex flex-col items-center gap-1 rounded-xl border-2 py-2.5 text-sm font-semibold transition', pay === k ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-200 text-slate-600 hover:border-slate-300')}>
                  <Icon className="size-5" />{label}
                </button>
              ))}
            </div>
          </Card>

          <Card className="sticky top-20 overflow-hidden">
            <div className="space-y-1.5 p-5 text-sm">
              <Row label="Gross amount" value={t ? money(t.subtotal) : '—'} />
              <Row label="Discount" value={t ? `− ${money(t.discount_total)}` : '—'} />
              <Row label="Taxable value" value={t ? money(t.taxable_total) : '—'} muted />
              {t && t.igst_total > 0 ? <Row label="IGST" value={money(t.igst_total)} muted /> : <>
                <Row label="CGST" value={t ? money(t.cgst_total) : '—'} muted />
                <Row label="SGST" value={t ? money(t.sgst_total) : '—'} muted />
              </>}
              <Row label="Round off" value={t ? money(t.round_off) : '—'} muted />
            </div>
            <div className="flex items-center justify-between bg-brand-700 px-5 py-4 text-white">
              <span className="text-sm font-medium">Net payable</span>
              <span className="text-2xl font-bold tabular-nums">{t ? money(t.grand_total) : money(0)}</span>
            </div>
            <div className="p-4">
              <Button size="lg" variant="success" icon={CheckCircle2} className="w-full" onClick={submit} loading={submitting} disabled={!canSubmit}>
                Complete sale & generate invoice
              </Button>
              {quote?.prices_include_gst && <p className="mt-2 text-center text-[11px] text-slate-500">MRP includes GST; the tax shown is the included component.</p>}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, muted }) {
  return <div className={cx('flex justify-between', muted && 'text-slate-500')}><span>{label}</span><span className="tabular-nums">{value}</span></div>;
}
