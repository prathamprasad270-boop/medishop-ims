import { Router } from 'express';
import { z } from 'zod';
import { db, txHelpers } from '../db/index.js';
import { ah, parse, zs, audit, notFound, conflict, nextCounter, paging, broadcast } from '../lib/core.js';
import { requirePerm } from '../middleware/auth.js';
import { moveStock, syncAlerts, assertDates, notify } from '../lib/stock.js';

const r = Router();

export const STOCK_CTE = `
  stock AS (
    SELECT medicine_id,
      COALESCE(SUM(quantity) FILTER (WHERE expiry_date > CURRENT_DATE), 0)::int AS available,
      COALESCE(SUM(quantity) FILTER (WHERE expiry_date <= CURRENT_DATE), 0)::int AS expired_qty,
      MIN(expiry_date) FILTER (WHERE quantity > 0 AND expiry_date > CURRENT_DATE) AS next_expiry,
      COUNT(*) FILTER (WHERE quantity > 0)::int AS batch_count,
      COALESCE(SUM(quantity * purchase_price) FILTER (WHERE expiry_date > CURRENT_DATE), 0)::numeric(14,2) AS stock_value
    FROM batches GROUP BY medicine_id
  )`;

export const STOCK_STATUS = `CASE WHEN COALESCE(s.available,0) = 0 THEN 'out' WHEN s.available <= m.min_stock THEN 'low' ELSE 'ok' END`;

const medicineSchema = z.object({
  name: zs.reqText(150),
  generic_name: zs.optText(150),
  brand_name: zs.optText(150),
  category: zs.reqText(80),
  manufacturer: zs.optText(150),
  dosage_form: zs.optText(60),
  strength: zs.optText(60),
  pack_size: zs.optText(60),
  schedule: z.enum(['OTC', 'G', 'H', 'H1', 'X']).default('OTC'),
  hsn_code: z.preprocess((v) => (v === '' ? null : v), z.string().trim().regex(/^\d{4,8}$/, 'HSN code must be 4–8 digits').nullable()).optional(),
  gst_rate: z.coerce.number().refine((v) => [0, 5, 12, 18, 28].includes(v), 'GST rate must be 0, 5, 12, 18 or 28'),
  purchase_price: zs.money,
  selling_price: zs.money,
  min_stock: zs.int.min(0, 'Cannot be negative').max(100000),
  supplier_id: zs.optId,
  barcode: z.preprocess((v) => (v === '' ? null : v), z.string().trim().max(64).nullable()).optional(),
  storage_location: zs.optText(80),
  description: zs.optText(2000),
});

const batchSchema = z.object({
  batch_no: zs.reqText(50),
  mfg_date: zs.optDate,
  expiry_date: zs.date,
  purchase_price: zs.money,
  selling_price: zs.money,
  quantity: zs.int.min(0, 'Cannot be negative').max(1_000_000),
  supplier_id: zs.optId,
});

const SORTS = {
  name: 'lower(m.name)', code: 'm.code', price: 'm.selling_price', quantity: 'available',
  expiry: 'next_expiry', category: 'm.category', created: 'm.created_at',
};

r.get('/', requirePerm('inventory.view', 'stock.view'), ah(async (req, res) => {
  const { page, pageSize, offset } = paging(req.query);
  const where = [];
  const params = [];
  const add = (v) => { params.push(v); return `$${params.length}`; };
  if (req.query.status === 'inactive') where.push('NOT m.is_active');
  else if (req.query.include_inactive !== '1') where.push('m.is_active');
  if (req.query.q) {
    const p = add(`%${req.query.q.trim()}%`);
    const exact = add(req.query.q.trim());
    where.push(`(m.name ILIKE ${p} OR m.generic_name ILIKE ${p} OR m.brand_name ILIKE ${p} OR m.code ILIKE ${p} OR m.barcode = ${exact}
      OR EXISTS (SELECT 1 FROM batches bb WHERE bb.medicine_id = m.id AND bb.batch_no ILIKE ${p}))`);
  }
  if (req.query.category) where.push(`m.category = ${add(req.query.category)}`);
  if (req.query.manufacturer) where.push(`m.manufacturer = ${add(req.query.manufacturer)}`);
  if (req.query.supplier_id) where.push(`m.supplier_id = ${add(Number(req.query.supplier_id))}`);
  if (['out', 'low', 'ok'].includes(req.query.stock)) where.push(`${STOCK_STATUS} = ${add(req.query.stock)}`);
  if (req.query.stock === 'attention') where.push(`${STOCK_STATUS} IN ('out','low')`);

  const sortCol = SORTS[req.query.sort] || SORTS.name;
  const dir = req.query.dir === 'desc' ? 'DESC' : 'ASC';
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const base = `WITH ${STOCK_CTE} SELECT m.*, sup.name AS supplier_name,
      COALESCE(s.available,0) AS available, COALESCE(s.expired_qty,0) AS expired_qty, s.next_expiry,
      COALESCE(s.batch_count,0) AS batch_count, COALESCE(s.stock_value,0) AS stock_value, ${STOCK_STATUS} AS stock_status
    FROM medicines m LEFT JOIN stock s ON s.medicine_id = m.id LEFT JOIN suppliers sup ON sup.id = m.supplier_id
    ${whereSql}`;
  const total = (await db.one(`SELECT COUNT(*)::int AS n FROM (${base}) x`, params)).n;
  const rows = await db.many(`${base} ORDER BY ${sortCol} ${dir} NULLS LAST, m.id LIMIT ${pageSize} OFFSET ${offset}`, params);
  res.json({ rows, total, page, pageSize });
}));

r.get('/meta', requirePerm('inventory.view', 'stock.view'), ah(async (req, res) => {
  const categories = (await db.many('SELECT DISTINCT category FROM medicines ORDER BY 1')).map((x) => x.category);
  const manufacturers = (await db.many("SELECT DISTINCT manufacturer FROM medicines WHERE manufacturer IS NOT NULL AND manufacturer <> '' ORDER BY 1")).map((x) => x.manufacturer);
  const suppliers = await db.many('SELECT id, code, name FROM suppliers WHERE is_active ORDER BY name');
  res.json({ categories, manufacturers, suppliers });
}));

r.get('/:id', requirePerm('inventory.view', 'stock.view'), ah(async (req, res) => {
  const id = Number(req.params.id);
  const med = await db.one(
    `WITH ${STOCK_CTE} SELECT m.*, sup.name AS supplier_name, sup.phone AS supplier_phone, sup.code AS supplier_code,
       COALESCE(s.available,0) AS available, COALESCE(s.expired_qty,0) AS expired_qty, s.next_expiry,
       COALESCE(s.stock_value,0) AS stock_value, ${STOCK_STATUS} AS stock_status, u.name AS created_by_name
     FROM medicines m LEFT JOIN stock s ON s.medicine_id = m.id LEFT JOIN suppliers sup ON sup.id = m.supplier_id
     LEFT JOIN users u ON u.id = m.created_by WHERE m.id = $1`, [id]);
  if (!med) throw notFound('Medicine');
  const batches = await db.many(
    `SELECT b.*, sup.name AS supplier_name, (b.expiry_date - CURRENT_DATE)::int AS days_left
     FROM batches b LEFT JOIN suppliers sup ON sup.id = b.supplier_id
     WHERE b.medicine_id = $1 ORDER BY (b.quantity = 0), b.expiry_date`, [id]);
  const movements = await db.many(
    `SELECT sm.*, b.batch_no, u.name AS user_name FROM stock_movements sm
     JOIN batches b ON b.id = sm.batch_id LEFT JOIN users u ON u.id = sm.user_id
     WHERE sm.medicine_id = $1 ORDER BY sm.created_at DESC, sm.id DESC LIMIT 50`, [id]);
  res.json({ medicine: med, batches, movements });
}));

async function checkBarcode(q, barcode, exceptId) {
  if (!barcode) return;
  const dup = (await q('SELECT id, name FROM medicines WHERE barcode = $1 AND id <> $2', [barcode, exceptId || 0])).rows[0];
  if (dup) throw conflict(`Barcode already used by ${dup.name}`);
}

r.post('/', requirePerm('inventory.manage'), ah(async (req, res) => {
  const data = parse(medicineSchema, req.body);
  const initial = req.body.initial_batch && req.body.initial_batch.batch_no ? parse(batchSchema, req.body.initial_batch) : null;
  if (initial) assertDates(initial.mfg_date, initial.expiry_date);
  const created = await db.tx(async (q) => {
    const { one } = txHelpers(q);
    await checkBarcode(q, data.barcode);
    const n = await nextCounter(q, 'medicine');
    const code = `MED-${String(n).padStart(4, '0')}`;
    const cols = Object.keys(data);
    const med = await one(
      `INSERT INTO medicines (code, created_by, ${cols.join(',')}) VALUES ($1, $2, ${cols.map((_, i) => `$${i + 3}`).join(',')}) RETURNING *`,
      [code, req.user.id, ...cols.map((c) => data[c] ?? null)]
    );
    if (initial) {
      const b = await one(
        `INSERT INTO batches (medicine_id, batch_no, mfg_date, expiry_date, purchase_price, selling_price, quantity, supplier_id)
         VALUES ($1,$2,$3,$4,$5,$6,0,$7) RETURNING id`,
        [med.id, initial.batch_no, initial.mfg_date, initial.expiry_date, initial.purchase_price, initial.selling_price, initial.supplier_id ?? data.supplier_id ?? null]
      );
      if (initial.quantity > 0) {
        await moveStock(q, { batchId: b.id, delta: initial.quantity, type: 'opening', reason: 'Opening stock', userId: req.user.id });
      }
    }
    await audit(q, req, 'create', 'medicine', med.id, { code, name: med.name, initial_batch: initial });
    await notify(q, { type: 'inventory', title: 'Medicine added', message: `${med.name} (${code}) was added by ${req.user.name}.`, link: `/medicines/${med.id}` });
    return med;
  });
  broadcast('inventory');
  syncAlerts();
  res.status(201).json(created);
}));

r.put('/:id', requirePerm('inventory.manage'), ah(async (req, res) => {
  const id = Number(req.params.id);
  const data = parse(medicineSchema, req.body);
  const updated = await db.tx(async (q) => {
    const before = (await q('SELECT * FROM medicines WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!before) throw notFound('Medicine');
    await checkBarcode(q, data.barcode, id);
    const cols = Object.keys(data);
    const row = (await q(
      `UPDATE medicines SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1 RETURNING *`,
      [id, ...cols.map((c) => data[c] ?? null)]
    )).rows[0];
    const changes = {};
    for (const c of cols) if (String(before[c] ?? '') !== String(row[c] ?? '')) changes[c] = { from: before[c], to: row[c] };
    await audit(q, req, 'update', 'medicine', id, changes);
    return row;
  });
  broadcast('inventory');
  syncAlerts();
  res.json(updated);
}));

r.post('/:id/status', requirePerm('inventory.manage'), ah(async (req, res) => {
  const id = Number(req.params.id);
  const { active } = parse(z.object({ active: z.boolean() }), req.body);
  const row = await db.tx(async (q) => {
    const m = (await q('UPDATE medicines SET is_active = $2, updated_at = now() WHERE id = $1 RETURNING id, name', [id, active])).rows[0];
    if (!m) throw notFound('Medicine');
    await audit(q, req, active ? 'activate' : 'deactivate', 'medicine', id, { name: m.name });
    return m;
  });
  broadcast('inventory');
  syncAlerts();
  res.json(row);
}));

// Hard delete is only possible for medicines that never had stock or transactions; otherwise deactivate.
r.delete('/:id', requirePerm('inventory.manage'), ah(async (req, res) => {
  const id = Number(req.params.id);
  await db.tx(async (q) => {
    const m = (await q('SELECT id, name, code FROM medicines WHERE id = $1', [id])).rows[0];
    if (!m) throw notFound('Medicine');
    const used = (await q(
      `SELECT (SELECT COUNT(*) FROM batches WHERE medicine_id = $1) + (SELECT COUNT(*) FROM purchase_items WHERE medicine_id = $1) AS n`, [id]
    )).rows[0].n;
    if (Number(used) > 0) throw conflict('This medicine has stock or transaction history, so it cannot be deleted. Deactivate it instead.');
    await q('DELETE FROM medicines WHERE id = $1', [id]);
    await audit(q, req, 'delete', 'medicine', id, { name: m.name, code: m.code });
  });
  broadcast('inventory');
  syncAlerts();
  res.json({ ok: true });
}));

// Add a batch manually (opening stock / stock found during audit). Purchases add batches via verification.
r.post('/:id/batches', requirePerm('stock.adjust'), ah(async (req, res) => {
  const id = Number(req.params.id);
  const data = parse(batchSchema.extend({ reason: zs.optText(300) }), req.body);
  assertDates(data.mfg_date, data.expiry_date);
  const batch = await db.tx(async (q) => {
    const m = (await q('SELECT id, name, supplier_id FROM medicines WHERE id = $1', [id])).rows[0];
    if (!m) throw notFound('Medicine');
    const dup = (await q('SELECT id FROM batches WHERE medicine_id = $1 AND batch_no = $2', [id, data.batch_no])).rows[0];
    if (dup) throw conflict(`Batch ${data.batch_no} already exists for this medicine — use a stock adjustment instead.`);
    const b = (await q(
      `INSERT INTO batches (medicine_id, batch_no, mfg_date, expiry_date, purchase_price, selling_price, quantity, supplier_id)
       VALUES ($1,$2,$3,$4,$5,$6,0,$7) RETURNING *`,
      [id, data.batch_no, data.mfg_date, data.expiry_date, data.purchase_price, data.selling_price, data.supplier_id ?? m.supplier_id]
    )).rows[0];
    if (data.quantity > 0) {
      await moveStock(q, { batchId: b.id, delta: data.quantity, type: 'opening', reason: data.reason || 'Opening stock', userId: req.user.id });
    }
    await audit(q, req, 'create', 'batch', b.id, { medicine: m.name, batch_no: b.batch_no, quantity: data.quantity, expiry_date: b.expiry_date });
    return b;
  });
  broadcast('inventory');
  syncAlerts();
  res.status(201).json(batch);
}));

export default r;
