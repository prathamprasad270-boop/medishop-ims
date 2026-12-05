import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { ah, parse, zs, audit, broadcast, notFound, nextCounter, paging } from '../lib/core.js';
import { requirePerm } from '../middleware/auth.js';

const r = Router();

const supplierSchema = z.object({
  name: zs.reqText(150),
  contact_person: zs.optText(120),
  phone: zs.phone,
  email: zs.email,
  address: zs.optText(500),
  gstin: zs.gstin,
  drug_license_no: zs.optText(60),
  products_supplied: zs.optText(1000),
  notes: zs.optText(1000),
});

r.get('/', requirePerm('suppliers.view', 'purchases.manage'), ah(async (req, res) => {
  const { page, pageSize, offset } = paging(req.query);
  const params = [];
  const where = [];
  if (req.query.include_inactive !== '1') where.push('s.is_active');
  if (req.query.q) {
    params.push(`%${req.query.q}%`);
    where.push(`(s.name ILIKE $1 OR s.code ILIKE $1 OR s.contact_person ILIKE $1 OR s.phone ILIKE $1 OR s.gstin ILIKE $1 OR s.products_supplied ILIKE $1)`);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (await db.one(`SELECT COUNT(*)::int AS n FROM suppliers s ${w}`, params)).n;
  const rows = await db.many(
    `SELECT s.*,
       (SELECT COUNT(*)::int FROM purchases p WHERE p.supplier_id = s.id AND p.status = 'completed') AS purchase_count,
       (SELECT COALESCE(SUM(total),0)::numeric(14,2) FROM purchases p WHERE p.supplier_id = s.id AND p.status = 'completed') AS purchase_value,
       (SELECT MAX(invoice_date) FROM purchases p WHERE p.supplier_id = s.id AND p.status = 'completed') AS last_purchase,
       (SELECT COUNT(*)::int FROM medicines m WHERE m.supplier_id = s.id) AS medicine_count
     FROM suppliers s ${w} ORDER BY lower(s.name) LIMIT ${pageSize} OFFSET ${offset}`, params);
  res.json({ rows, total, page, pageSize });
}));

r.get('/:id', requirePerm('suppliers.view'), ah(async (req, res) => {
  const id = Number(req.params.id);
  const supplier = await db.one('SELECT * FROM suppliers WHERE id = $1', [id]);
  if (!supplier) throw notFound('Supplier');
  const purchases = await db.many(
    `SELECT p.id, p.purchase_no, p.supplier_invoice_no, p.invoice_date, p.status, p.total,
       (SELECT COUNT(*)::int FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count
     FROM purchases p WHERE p.supplier_id = $1 ORDER BY p.invoice_date DESC, p.id DESC LIMIT 100`, [id]);
  const medicines = await db.many(
    `SELECT DISTINCT m.id, m.code, m.name, m.category FROM medicines m
     WHERE m.supplier_id = $1 OR m.id IN (SELECT pi.medicine_id FROM purchase_items pi JOIN purchases p ON p.id = pi.purchase_id WHERE p.supplier_id = $1)
     ORDER BY m.name`, [id]);
  const stats = await db.one(
    `SELECT COUNT(*) FILTER (WHERE status='completed')::int AS completed, COUNT(*) FILTER (WHERE status='pending')::int AS pending,
       COALESCE(SUM(total) FILTER (WHERE status='completed'),0)::numeric(14,2) AS value FROM purchases WHERE supplier_id = $1`, [id]);
  res.json({ supplier, purchases, medicines, stats });
}));

r.post('/', requirePerm('suppliers.manage'), ah(async (req, res) => {
  const data = parse(supplierSchema, req.body);
  const row = await db.tx(async (q) => {
    const n = await nextCounter(q, 'supplier');
    const code = `SUP-${String(n).padStart(3, '0')}`;
    const cols = Object.keys(data);
    const s = (await q(
      `INSERT INTO suppliers (code, ${cols.join(',')}) VALUES ($1, ${cols.map((_, i) => `$${i + 2}`).join(',')}) RETURNING *`,
      [code, ...cols.map((c) => data[c] ?? null)]
    )).rows[0];
    await audit(q, req, 'create', 'supplier', s.id, { code, name: s.name });
    return s;
  });
  broadcast('suppliers');
  res.status(201).json(row);
}));

r.put('/:id', requirePerm('suppliers.manage'), ah(async (req, res) => {
  const id = Number(req.params.id);
  const data = parse(supplierSchema, req.body);
  const row = await db.tx(async (q) => {
    const cols = Object.keys(data);
    const s = (await q(
      `UPDATE suppliers SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1 RETURNING *`,
      [id, ...cols.map((c) => data[c] ?? null)]
    )).rows[0];
    if (!s) throw notFound('Supplier');
    await audit(q, req, 'update', 'supplier', id, { name: s.name });
    return s;
  });
  broadcast('suppliers');
  res.json(row);
}));

r.post('/:id/status', requirePerm('suppliers.manage'), ah(async (req, res) => {
  const id = Number(req.params.id);
  const { active } = parse(z.object({ active: z.boolean() }), req.body);
  const row = await db.tx(async (q) => {
    const s = (await q('UPDATE suppliers SET is_active = $2, updated_at = now() WHERE id = $1 RETURNING id, name', [id, active])).rows[0];
    if (!s) throw notFound('Supplier');
    await audit(q, req, active ? 'activate' : 'deactivate', 'supplier', id, { name: s.name });
    return s;
  });
  broadcast('suppliers');
  res.json(row);
}));

export default r;
