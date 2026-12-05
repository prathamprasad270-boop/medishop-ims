import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { ah, parse, zs, audit, broadcast, conflict, notFound, nextCounter, financialYear, paging, HttpError } from '../lib/core.js';
import { requirePerm } from '../middleware/auth.js';
import { computeBill, moveStock, syncAlerts } from '../lib/stock.js';
import { getSettings } from '../lib/settings.js';
import { config } from '../config.js';
import { invoicePdf } from '../lib/exporters.js';

const r = Router();

const cartSchema = z.object({
  items: z.array(z.object({
    medicine_id: zs.posInt,
    quantity: zs.posInt.max(10000),
    discount_percent: z.coerce.number().min(0).max(100).optional(),
  })).min(1, 'Add at least one medicine'),
});

const saleSchema = cartSchema.extend({
  payment_method: z.enum(['cash', 'upi', 'card']),
  customer_name: zs.optText(120),
  customer_phone: zs.phone,
  doctor_name: zs.optText(120),
  prescription_ref: zs.optText(120),
  notes: zs.optText(500),
});

// Medicine lookup for the billing screen: shows sellable stock and the FEFO price that will be charged.
r.get('/products', requirePerm('sales.create'), ah(async (req, res) => {
  const s = await getSettings();
  const block = Number(s.sales.block_days_before_expiry) || 0;
  const q = String(req.query.q || '').trim();
  if (!q) return res.json([]);
  const rows = await db.many(
    `SELECT m.id, m.code, m.name, m.generic_name, m.strength, m.dosage_form, m.pack_size, m.schedule, m.gst_rate, m.barcode, m.storage_location,
       COALESCE(SUM(b.quantity) FILTER (WHERE b.expiry_date > CURRENT_DATE + $2::int), 0)::int AS sellable,
       COALESCE(SUM(b.quantity) FILTER (WHERE b.expiry_date <= CURRENT_DATE + $2::int), 0)::int AS blocked_qty,
       (SELECT bb.selling_price FROM batches bb WHERE bb.medicine_id = m.id AND bb.quantity > 0 AND bb.expiry_date > CURRENT_DATE + $2::int
          ORDER BY bb.expiry_date, bb.id LIMIT 1) AS next_price,
       (SELECT bb.expiry_date FROM batches bb WHERE bb.medicine_id = m.id AND bb.quantity > 0 AND bb.expiry_date > CURRENT_DATE + $2::int
          ORDER BY bb.expiry_date, bb.id LIMIT 1) AS next_expiry
     FROM medicines m LEFT JOIN batches b ON b.medicine_id = m.id
     WHERE m.is_active AND (m.name ILIKE $1 OR m.generic_name ILIKE $1 OR m.brand_name ILIKE $1 OR m.code ILIKE $1 OR m.barcode = $3)
     GROUP BY m.id ORDER BY (m.barcode = $3) DESC NULLS LAST, lower(m.name) LIMIT 15`,
    [`%${q}%`, block, q]);
  res.json(rows);
}));

r.post('/quote', requirePerm('sales.create'), ah(async (req, res) => {
  const cart = parse(cartSchema, req.body);
  const bill = await db.tx((q) => computeBill(q, cart));
  res.json(bill);
}));

r.post('/', requirePerm('sales.create'), ah(async (req, res) => {
  const data = parse(saleSchema, req.body);
  const s = await getSettings();
  const sale = await db.tx(async (q) => {
    // Lock the batches while allocating so two counters can't sell the same units.
    const bill = await computeBill(q, data, { lock: true });
    if (bill.problems.length) {
      throw new HttpError(409, bill.problems[0].message, { problems: bill.problems });
    }
    if (bill.needs_prescription && (!data.customer_name || !data.doctor_name)) {
      throw new HttpError(422, `This bill contains Schedule ${bill.prescription_schedules.join('/')} medicines: patient name and prescribing doctor are required.`, { fields: { doctor_name: 'Required for scheduled drugs' } });
    }
    const fy = financialYear(config.timezone);
    const seq = await nextCounter(q, `invoice:${fy}`);
    const invoiceNo = `${s.invoice.prefix || 'INV'}/${fy}/${String(seq).padStart(5, '0')}`;
    const t = bill.totals;
    const row = (await q(
      `INSERT INTO sales (invoice_no, customer_name, customer_phone, doctor_name, prescription_ref, subtotal, discount_total, taxable_total,
         cgst_total, sgst_total, igst_total, tax_total, round_off, grand_total, payment_method, prices_include_gst, notes, user_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *`,
      [invoiceNo, data.customer_name ?? null, data.customer_phone ?? null, data.doctor_name ?? null, data.prescription_ref ?? null,
        t.subtotal, t.discount_total, t.taxable_total, t.cgst_total, t.sgst_total, t.igst_total, t.tax_total, t.round_off, t.grand_total,
        data.payment_method, bill.prices_include_gst, data.notes ?? null, req.user.id]
    )).rows[0];
    for (const l of bill.lines) {
      await q(
        `INSERT INTO sale_items (sale_id, medicine_id, batch_id, medicine_name, batch_no, expiry_date, hsn_code, schedule, quantity, unit_price, unit_cost,
           discount_percent, discount_amount, gst_rate, taxable_value, tax_amount, line_total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
        [row.id, l.medicine_id, l.batch_id, l.medicine_name, l.batch_no, l.expiry_date, l.hsn_code, l.schedule, l.quantity, l.unit_price, l.unit_cost,
          l.discount_percent, l.discount_amount, l.gst_rate, l.taxable_value, l.tax_amount, l.line_total]
      );
      await moveStock(q, { batchId: l.batch_id, delta: -l.quantity, type: 'sale', reason: `Sale ${invoiceNo}`, refType: 'sale', refId: row.id, userId: req.user.id });
    }
    await audit(q, req, 'create', 'sale', row.id, { invoice_no: invoiceNo, total: t.grand_total, items: bill.lines.length, payment: data.payment_method });
    return row;
  });
  broadcast('sales');
  broadcast('inventory');
  syncAlerts();
  res.status(201).json(sale);
}));

r.get('/', requirePerm('sales.view'), ah(async (req, res) => {
  const { page, pageSize, offset } = paging(req.query);
  const params = [];
  const where = [];
  const add = (v) => { params.push(v); return `$${params.length}`; };
  if (req.query.from) where.push(`s.created_at >= ${add(req.query.from)}::date`);
  if (req.query.to) where.push(`s.created_at < ${add(req.query.to)}::date + 1`);
  if (req.query.payment_method) where.push(`s.payment_method = ${add(req.query.payment_method)}`);
  if (req.query.status) where.push(`s.status = ${add(req.query.status)}`);
  if (req.query.q) { const p = add(`%${req.query.q}%`); where.push(`(s.invoice_no ILIKE ${p} OR s.customer_name ILIKE ${p} OR s.customer_phone ILIKE ${p})`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const agg = await db.one(
    `SELECT COUNT(*)::int AS n, COALESCE(SUM(grand_total) FILTER (WHERE status='completed'),0)::numeric(14,2) AS total FROM sales s ${w}`, params);
  const rows = await db.many(
    `SELECT s.*, u.name AS user_name, (SELECT COALESCE(SUM(quantity),0)::int FROM sale_items si WHERE si.sale_id = s.id) AS units
     FROM sales s LEFT JOIN users u ON u.id = s.user_id ${w} ORDER BY s.created_at DESC, s.id DESC LIMIT ${pageSize} OFFSET ${offset}`, params);
  res.json({ rows, total: agg.n, sum: agg.total, page, pageSize });
}));

async function loadSale(id) {
  const sale = await db.one('SELECT s.*, u.name AS user_name FROM sales s LEFT JOIN users u ON u.id = s.user_id WHERE s.id = $1', [id]);
  if (!sale) throw notFound('Sale');
  sale.items = await db.many('SELECT * FROM sale_items WHERE sale_id = $1 ORDER BY id', [id]);
  return sale;
}

r.get('/:id', requirePerm('sales.view', 'sales.create'), ah(async (req, res) => {
  const sale = await loadSale(Number(req.params.id));
  const s = await getSettings();
  res.json({ sale, shop: s.shop, invoice: s.invoice, tax: s.tax });
}));

r.get('/:id/pdf', requirePerm('sales.view', 'sales.create'), ah(async (req, res) => {
  const sale = await loadSale(Number(req.params.id));
  const s = await getSettings();
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${sale.invoice_no.replace(/\//g, '-')}.pdf"`);
  invoicePdf(res, sale, s);
}));

// Cancel a sale: returns every unit to the batch it came from.
r.post('/:id/cancel', requirePerm('sales.cancel'), ah(async (req, res) => {
  const id = Number(req.params.id);
  const { reason } = parse(z.object({ reason: zs.reqText(300) }), req.body);
  await db.tx(async (q) => {
    const sale = (await q('SELECT * FROM sales WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!sale) throw notFound('Sale');
    if (sale.status === 'cancelled') throw conflict('Sale is already cancelled');
    const items = (await q('SELECT * FROM sale_items WHERE sale_id = $1', [id])).rows;
    for (const it of items) {
      await moveStock(q, { batchId: it.batch_id, delta: it.quantity, type: 'sale_return', reason: `Cancelled ${sale.invoice_no}: ${reason}`, refType: 'sale', refId: id, userId: req.user.id });
    }
    await q(`UPDATE sales SET status = 'cancelled', cancel_reason = $2 WHERE id = $1`, [id, reason]);
    await audit(q, req, 'cancel', 'sale', id, { invoice_no: sale.invoice_no, reason, total: sale.grand_total });
  });
  broadcast('sales');
  broadcast('inventory');
  syncAlerts();
  res.json({ ok: true });
}));

export default r;
