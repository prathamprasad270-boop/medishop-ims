import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Printer, FileDown, Ban, Plus, CheckCircle2 } from 'lucide-react';
import { useAuth, useFetch } from '../lib/app-state.jsx';
import { api, download } from '../lib/api.js';
import { money, dateTime, date, PAYMENT_LABELS } from '../lib/format.js';
import { Button, Loading, ErrorState, Alert, useConfirm, useToast } from '../components/ui.jsx';

export default function Invoice() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const { data, error, loading, reload } = useFetch(`/sales/${id}`, null, { topics: ['sales'] });
  if (loading && !data) return <Loading />;
  if (error) return <div className="p-6"><ErrorState error={error} /></div>;
  const { sale: s, shop, invoice } = data;

  const cancel = async () => {
    const reason = await confirm({ title: `Cancel ${s.invoice_no}?`, message: 'All units will be returned to the batches they came from. The invoice stays on record marked as cancelled.', input: 'Reason for cancellation', inputRequired: true, confirmLabel: 'Cancel sale', danger: true });
    if (!reason) return;
    try { await api(`/sales/${s.id}/cancel`, { method: 'POST', body: { reason } }); toast.success('Sale cancelled and stock restored'); reload(); } catch (e) { toast.error(e.message); }
  };

  return (
    <div className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-3xl flex-wrap items-center gap-2 px-4">
        <Button variant="secondary" icon={ArrowLeft} onClick={() => (window.history.length > 1 ? nav(-1) : nav('/sales'))}>Back</Button>
        <div className="ml-auto flex flex-wrap gap-2">
          {can('sales.cancel') && s.status === 'completed' && <Button variant="secondary" icon={Ban} onClick={cancel}>Cancel sale</Button>}
          <Button variant="secondary" icon={FileDown} onClick={() => download(`/sales/${s.id}/pdf`).catch((e) => toast.error(e.message))}>Download PDF</Button>
          <Button variant="secondary" icon={Printer} onClick={() => window.print()}>Print</Button>
          {can('sales.create') && <Link to="/sales/new"><Button icon={Plus}>New bill</Button></Link>}
        </div>
      </div>
      {params.get('new') && s.status === 'completed' && (
        <div className="no-print mx-auto mb-4 max-w-3xl px-4"><Alert tone="green" icon={CheckCircle2}>Sale completed. Stock has been deducted from the earliest-expiring batches.</Alert></div>
      )}

      <div className="print-area mx-auto max-w-3xl rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-200 sm:p-10">
        {s.status === 'cancelled' && <div className="mb-4 rounded-lg border-2 border-red-300 bg-red-50 px-4 py-2 text-center text-sm font-bold uppercase tracking-wide text-red-700">Cancelled — {s.cancel_reason}</div>}
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row">
          <div>
            <h1 className="text-xl font-bold text-brand-800">{shop.name}</h1>
            <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-600">
              {[shop.address, [shop.city, shop.state, shop.pincode].filter(Boolean).join(', ')].filter(Boolean).join('\n')}
              {shop.phone && `\nPh: ${shop.phone}`}{shop.email && ` · ${shop.email}`}
            </p>
            <p className="mt-1 text-xs text-slate-600">{shop.gstin && <>GSTIN: <b>{shop.gstin}</b></>}{shop.drug_license_no && <> · DL No: {shop.drug_license_no}</>}</p>
          </div>
          <div className="sm:text-right">
            <p className="text-sm font-bold uppercase tracking-wider text-slate-500">Tax invoice</p>
            <p className="mt-1 font-mono text-sm font-semibold">{s.invoice_no}</p>
            <p className="text-xs text-slate-600">{dateTime(s.created_at)}</p>
            <p className="text-xs text-slate-600">Payment: <b>{PAYMENT_LABELS[s.payment_method]}</b></p>
          </div>
        </div>
        <div className="grid gap-2 border-b border-slate-200 py-4 text-sm sm:grid-cols-2">
          <p><span className="text-slate-500">Patient / customer:</span> <b>{s.customer_name || 'Walk-in customer'}</b>{s.customer_phone && ` (${s.customer_phone})`}</p>
          {s.doctor_name && <p className="sm:text-right"><span className="text-slate-500">Prescribed by:</span> <b>{s.doctor_name}</b>{s.prescription_ref && ` · Rx ${s.prescription_ref}`}</p>}
        </div>
        <div className="overflow-x-auto">
          <table className="mt-3 w-full text-sm">
            <thead>
              <tr className="border-b border-slate-300 text-left text-[11px] uppercase tracking-wide text-slate-500">
                <th className="py-2 pr-2">#</th><th className="py-2 pr-2">Medicine</th><th className="py-2 pr-2">HSN</th><th className="py-2 pr-2">Batch</th><th className="py-2 pr-2">Exp</th>
                <th className="py-2 pr-2 text-right">Qty</th><th className="py-2 pr-2 text-right">MRP</th><th className="py-2 pr-2 text-right">Disc</th><th className="py-2 pr-2 text-right">GST</th><th className="py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {s.items.map((it, i) => (
                <tr key={it.id}>
                  <td className="py-2 pr-2 text-slate-400">{i + 1}</td>
                  <td className="py-2 pr-2 font-medium">{it.medicine_name}{it.schedule && it.schedule !== 'OTC' && <span className="ml-1 text-[10px] font-bold text-violet-700">[{it.schedule}]</span>}</td>
                  <td className="py-2 pr-2 text-xs text-slate-500">{it.hsn_code}</td>
                  <td className="py-2 pr-2 font-mono text-xs">{it.batch_no}</td>
                  <td className="py-2 pr-2 text-xs">{date(it.expiry_date).slice(3)}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{it.quantity}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{money(it.unit_price)}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{Number(it.discount_amount) ? money(it.discount_amount) : '—'}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{Number(it.gst_rate)}%</td>
                  <td className="py-2 text-right font-semibold tabular-nums">{money(it.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex flex-col-reverse gap-6 border-t border-slate-200 pt-4 sm:flex-row sm:justify-between">
          <div className="max-w-sm text-xs leading-relaxed text-slate-500">
            <p>{s.prices_include_gst ? 'Prices are MRP inclusive of GST; tax shown is the included component.' : 'GST charged on top of listed prices.'}</p>
            {invoice.terms && <p className="mt-2">{invoice.terms}</p>}
            {invoice.show_pharmacist && s.user_name && <p className="mt-2">Billed by: {s.user_name}</p>}
          </div>
          <div className="w-full space-y-1 text-sm sm:w-64">
            {[['Gross amount', money(s.subtotal)], ['Discount', `− ${money(s.discount_total)}`], ['Taxable value', money(s.taxable_total)],
              ...(Number(s.igst_total) > 0 ? [['IGST', money(s.igst_total)]] : [['CGST', money(s.cgst_total)], ['SGST', money(s.sgst_total)]]),
              ['Round off', money(s.round_off)]].map(([k, v]) => <div key={k} className="flex justify-between text-slate-600"><span>{k}</span><span className="tabular-nums">{v}</span></div>)}
            <div className="mt-2 flex justify-between rounded-lg bg-brand-700 px-3 py-2 text-base font-bold text-white print:bg-white print:text-black print:ring-1 print:ring-black"><span>Net payable</span><span className="tabular-nums">{money(s.grand_total)}</span></div>
          </div>
        </div>
        {invoice.footer && <p className="mt-8 text-center text-sm font-semibold text-brand-700">{invoice.footer}</p>}
        <p className="mt-2 text-center text-[10px] text-slate-400">Computer-generated invoice</p>
      </div>
    </div>
  );
}
