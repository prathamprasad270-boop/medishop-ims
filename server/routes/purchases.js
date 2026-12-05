import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { ah, parse, zs, audit, broadcast, conflict, notFound, nextCounter, paging, round2, badRequest } from '../lib/core.js';
import { requirePerm } from '../middleware/auth.js';
import { moveStock, syncAlerts, notify } from '../lib/stock.js';

const r = Router();

const itemSchema = z.object({
  medicine_id: zs.posInt,
  batch_no: zs.reqText(50),
  mfg_date: zs.optDate,
  expiry_date: zs.date,
  quantity: zs.posInt.max(1_000_000),
  free_quantity: zs.int.min(0).max(1_000_000).default(0),
  purchase_price: zs.money,
  selling_price: zs.money,
  gst_rate: z.coerce.number().refine((v) => [0, 5, 12, 18, 28].includes(v), 'GST rate must be 0, 5, 12, 18 or 28'),
});

const purchaseSchema = z.object({
  supplier_id: zs.posInt,
  supplier_invoice_no: zs.reqText(60),
  invoice_date: zs.date,
  notes: zs.optText(1000),
  items: z.array(itemSchema).min(1, 'Add at least one item'),
});

function validateItems(items) {
  items.forEach((it, i) => {
    if (it.mfg_date && it.mfg_date >= it.expiry_date) throw badRequest(`Item ${i + 1}: manufacturing date must be before expiry date`);
  });
  const seen = new Set();
  for (const it of items) {
    const k = `${it.medicine_id}|${it.batch_no.toLowerCase()}`;
    if (seen.has(k)) throw badRequest(`Batch ${it.batch_no} is listed twice for the same medicine`);
    seen.add(k);
  }
}

function totals(items) {
  let subtotal = 0, tax = 0;
  const lines = items.map((it) => {
    const base = round2(it.quantity * it.purchase_price);
    const t = round2((base * it.gst_rate) / 100);
    subtotal += base; tax += t;
    return { ...it, line_total: round2(base + t) };
  });
  return { lines, subtotal: round2(subtotal), tax_total: round2(tax), total: round2(subtotal + tax) };
}

async function writeItems(q, purchaseId, lines) {
  await q('DELETE FROM purchase_items WHERE purchase_id = $1', [purchaseId]);
  for (const l of lines) {
    const med = (await q('SELECT id FROM medicines WHERE id = $1', [l.medicine_id])).rows[0];
    if (!med) throw badRequest(`Medicine ${l.medicine_id} not found`);
    await q(
      `INSERT INTO purchase_items (purchase_id, medicine_id, batch_no, mfg_date, expiry_date, quantity, free_quantity, purchase_price, selling_price, gst_rate, line_total)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [purchaseId, l.medicine_id, l.batch_no, l.mfg_date ?? null, l.expiry_date, l.quantity, l.free_quantity || 0, l.purchase_price, l.selling_price, l.gst_rate, l.line_total]
    );
  }
}

r.get('/', requirePerm('purchases.view'), ah(async (req, res) => {
  const { page, pageSize, offset } = paging(req.query);
  const params = [];
  const where = [];
  const add = (v) => { params.push(v); return `$${params.length}`; };
  if (req.query.status) where.push(`p.status = ${add(req.query.status)}`);
  if (req.query.supplier_id) where.push(`p.supplier_id = ${add(Number(req.query.supplier_id))}`);
  if (req.query.from) where.push(`p.invoice_date >= ${add(req.query.from)}::date`);
  if (req.query.to) where.push(`p.invoice_date <= ${add(req.query.to)}::date`);
  if (req.query.q) { const p = add(`%${req.query.q}%`); where.push(`(p.purchase_no ILIKE ${p} OR p.supplier_invoice_no ILIKE ${p} OR s.name ILIKE ${p})`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from = `FROM purchases p JOIN suppliers s ON s.id = p.supplier_id ${w}`;
  const total = (await db.one(`SELECT COUNT(*)::int AS n ${from}`, params)).n;
  const counts = await db.many(`SELECT status, COUNT(*)::int AS n FROM purchases GROUP BY status`);
  const rows = await db.many(
    `SELECT p.*, s.name AS supplier_name, (SELECT COUNT(*)::int FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count
     ${from} ORDER BY p.created_at DESC, p.id DESC LIMIT ${pageSize} OFFSET ${offset}`, params);
  res.json({ rows, total, page, pageSize, counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) });
}));

r.get('/:id', requirePerm('purchases.view'), ah(async (req, res) => {
  const id = Number(req.params.id);
  const p = await db.one(
    `SELECT p.*, s.name AS supplier_name, s.gstin AS supplier_gstin, s.phone AS supplier_phone, cu.name AS created_by_name, vu.name AS verified_by_name
     FROM purchases p JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN users cu ON cu.id = p.created_by LEFT JOIN users vu ON vu.id = p.verified_by
     WHERE p.id = $1`, [id]);
  if (!p) throw notFound('Purchase');
  p.items = await db.many(
    `SELECT pi.*, m.name AS medicine_name, m.code AS medicine_code FROM purchase_items pi JOIN medicines m ON m.id = pi.medicine_id
     WHERE pi.purchase_id = $1 ORDER BY pi.id`, [id]);
  res.json(p);
}));

r.post('/', requirePerm('purchases.manage'), ah(async (req, res) => {
  const data = parse(purchaseSchema, req.body);
  validateItems(data.items);
  const t = totals(data.items);
  const row = await db.tx(async (q) => {
    const sup = (await q('SELECT id, name FROM suppliers WHERE id = $1', [data.supplier_id])).rows[0];
    if (!sup) throw badRequest('Supplier not found');
    const dup = (await q('SELECT purchase_no FROM purchases WHERE supplier_id = $1 AND supplier_invoice_no = $2', [data.supplier_id, data.supplier_invoice_no])).rows[0];
    if (dup) throw conflict(`Invoice ${data.supplier_invoice_no} from this supplier is already recorded (${dup.purchase_no})`);
    const n = await nextCounter(q, 'purchase');
    const no = `PUR-${String(n).padStart(5, '0')}`;
    const p = (await q(
      `INSERT INTO purchases (purchase_no, supplier_id, supplier_invoice_no, invoice_date, notes, subtotal, tax_total, total, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [no, data.supplier_id, data.supplier_invoice_no, data.invoice_date, data.notes ?? null, t.subtotal, t.tax_total, t.total, req.user.id]
    )).rows[0];
    await writeItems(q, p.id, t.lines);
    await audit(q, req, 'create', 'purchase', p.id, { purchase_no: no, supplier: sup.name, total: t.total, items: t.lines.length });
    await notify(q, { type: 'purchase', title: 'New purchase recorded', message: `${no} from ${sup.name} (₹${t.total.toFixed(2)}) is awaiting verification.`, link: `/purchases/${p.id}` });
    return p;
  });
  broadcast('purchases');
  broadcast('notifications');
  res.status(201).json(row);
}));

r.put('/:id', requirePerm('purchases.manage'), ah(async (req, res) => {
  const id = Number(req.params.id);
  const data = parse(purchaseSchema, req.body);
  validateItems(data.items);
  const t = totals(data.items);
  const row = await db.tx(async (q) => {
    const p = (await q('SELECT * FROM purchases WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!p) throw notFound('Purchase');
    if (p.status !== 'pending') throw conflict('Only pending purchases can be edited');
    const out = (await q(
      `UPDATE purchases SET supplier_id=$2, supplier_invoice_no=$3, invoice_date=$4, notes=$5, subtotal=$6, tax_total=$7, total=$8 WHERE id=$1 RETURNING *`,
      [id, data.supplier_id, data.supplier_invoice_no, data.invoice_date, data.notes ?? null, t.subtotal, t.tax_total, t.total]
    )).rows[0];
    await writeItems(q, id, t.lines);
    await audit(q, req, 'update', 'purchase', id, { purchase_no: p.purchase_no, total: t.total });
    return out;
  });
  broadcast('purchases');
  res.json(row);
}));

// Verification is the step that actually adds stock: each item goes into its batch (created if new).
r.post('/:id/verify', requirePerm('purchases.verify'), ah(async (req, res) => {
  const id = Number(req.params.id);
  const result = await db.tx(async (q) => {
    const p = (await q('SELECT p.*, s.name AS supplier_name FROM purchases p JOIN suppliers s ON s.id = p.supplier_id WHERE p.id = $1 FOR UPDATE OF p', [id])).rows[0];
    if (!p) throw notFound('Purchase');
    if (p.status !== 'pending') throw conflict(`Purchase is already ${p.status}`);
    const items = (await q('SELECT pi.*, m.name AS medicine_name FROM purchase_items pi JOIN medicines m ON m.id = pi.medicine_id WHERE purchase_id = $1', [id])).rows;
    let units = 0;
    for (const it of items) {
      let batch = (await q('SELECT * FROM batches WHERE medicine_id = $1 AND batch_no = $2 FOR UPDATE', [it.medicine_id, it.batch_no])).rows[0];
      if (batch && batch.expiry_date !== it.expiry_date) {
        throw conflict(`${it.medicine_name} batch ${it.batch_no} already exists with expiry ${batch.expiry_date}, but this purchase says ${it.expiry_date}. Correct the purchase before verifying.`);
      }
      if (!batch) {
        batch = (await q(
          `INSERT INTO batches (medicine_id, batch_no, mfg_date, expiry_date, purchase_price, selling_price, quantity, supplier_id)
           VALUES ($1,$2,$3,$4,$5,$6,0,$7) RETURNING *`,
          [it.medicine_id, it.batch_no, it.mfg_date, it.expiry_date, it.purchase_price, it.selling_price, p.supplier_id]
        )).rows[0];
      } else {
        await q('UPDATE batches SET purchase_price = $2, selling_price = $3, supplier_id = $4 WHERE id = $1', [batch.id, it.purchase_price, it.selling_price, p.supplier_id]);
      }
      const qty = it.quantity + (it.free_quantity || 0);
      await moveStock(q, { batchId: batch.id, delta: qty, type: 'purchase', reason: `Purchase ${p.purchase_no} (inv ${p.supplier_invoice_no})`, refType: 'purchase', refId: id, userId: req.user.id });
      await q('UPDATE purchase_items SET batch_id = $2 WHERE id = $1', [it.id, batch.id]);
      await q('UPDATE medicines SET purchase_price = $2, selling_price = $3, updated_at = now() WHERE id = $1', [it.medicine_id, it.purchase_price, it.selling_price]);
      units += qty;
    }
    await q(`UPDATE purchases SET status = 'completed', verified_by = $2, verified_at = now() WHERE id = $1`, [id, req.user.id]);
    await audit(q, req, 'verify', 'purchase', id, { purchase_no: p.purchase_no, units, items: items.length });
    await notify(q, { type: 'purchase', title: 'Purchase verified', message: `${p.purchase_no} from ${p.supplier_name}: ${units} units added to stock.`, link: `/purchases/${id}` });
    return { units };
  });
  broadcast('purchases');
  broadcast('inventory');
  syncAlerts();
  res.json(result);
}));

r.post('/:id/cancel', requirePerm('purchases.manage'), ah(async (req, res) => {
  const id = Number(req.params.id);
  const { reason } = parse(z.object({ reason: zs.optText(300) }), req.body || {});
  await db.tx(async (q) => {
    const p = (await q('SELECT * FROM purchases WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!p) throw notFound('Purchase');
    if (p.status !== 'pending') throw conflict('Only pending purchases can be cancelled');
    await q(`UPDATE purchases SET status = 'cancelled', notes = COALESCE(notes || E'\\n', '') || $2 WHERE id = $1`, [id, `Cancelled: ${reason || 'no reason given'}`]);
    await audit(q, req, 'cancel', 'purchase', id, { purchase_no: p.purchase_no, reason });
  });
  broadcast('purchases');
  res.json({ ok: true });
}));

export default r;
