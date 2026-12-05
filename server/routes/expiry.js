import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { ah, parse, zs, audit, broadcast, badRequest, paging } from '../lib/core.js';
import { requirePerm } from '../middleware/auth.js';
import { moveStock, syncAlerts } from '../lib/stock.js';
import { getSettings } from '../lib/settings.js';

const r = Router();

// Bucket counts for the configured windows (e.g. 30/60/90) plus already expired.
r.get('/summary', requirePerm('expiry.view'), ah(async (req, res) => {
  const s = await getSettings();
  const windows = [...s.expiry.windows].map(Number).sort((a, b) => a - b);
  const buckets = [];
  let prev = 0;
  for (const w of windows) {
    const row = await db.one(
      `SELECT COUNT(*)::int AS batches, COALESCE(SUM(quantity),0)::int AS units, COALESCE(SUM(quantity*purchase_price),0)::numeric(14,2) AS value
       FROM batches WHERE quantity > 0 AND expiry_date > CURRENT_DATE + $1::int AND expiry_date <= CURRENT_DATE + $2::int`, [prev, w]);
    buckets.push({ key: `${w}`, label: `Within ${w} days`, from: prev, to: w, ...row });
    prev = w;
  }
  const expired = await db.one(
    `SELECT COUNT(*)::int AS batches, COALESCE(SUM(quantity),0)::int AS units, COALESCE(SUM(quantity*purchase_price),0)::numeric(14,2) AS value
     FROM batches WHERE quantity > 0 AND expiry_date <= CURRENT_DATE`);
  res.json({ windows, buckets, expired: { key: 'expired', label: 'Already expired', ...expired } });
}));

// Batch-wise expiry list. bucket = 'expired' | a window value (cumulative: within N days) | 'all'
r.get('/batches', requirePerm('expiry.view'), ah(async (req, res) => {
  const bucket = String(req.query.bucket || '30');
  const params = [];
  let cond;
  if (bucket === 'expired') cond = 'b.expiry_date <= CURRENT_DATE';
  else if (bucket === 'all') cond = 'TRUE';
  else {
    const days = Math.max(1, Math.min(3650, parseInt(bucket, 10) || 30));
    params.push(days);
    cond = `b.expiry_date > CURRENT_DATE AND b.expiry_date <= CURRENT_DATE + $1::int`;
  }
  const extra = [];
  if (req.query.q) { params.push(`%${req.query.q}%`); extra.push(`(m.name ILIKE $${params.length} OR b.batch_no ILIKE $${params.length})`); }
  if (req.query.category) { params.push(req.query.category); extra.push(`m.category = $${params.length}`); }
  const rows = await db.many(
    `SELECT b.id, b.batch_no, b.mfg_date, b.expiry_date, b.quantity, b.purchase_price, b.selling_price,
       (b.expiry_date - CURRENT_DATE)::int AS days_left, (b.quantity * b.purchase_price)::numeric(14,2) AS value,
       m.id AS medicine_id, m.name AS medicine_name, m.code AS medicine_code, m.category, m.manufacturer, m.storage_location,
       sup.name AS supplier_name
     FROM batches b JOIN medicines m ON m.id = b.medicine_id LEFT JOIN suppliers sup ON sup.id = b.supplier_id
     WHERE b.quantity > 0 AND ${cond} ${extra.length ? 'AND ' + extra.join(' AND ') : ''}
     ORDER BY b.expiry_date, m.name`, params);
  res.json(rows);
}));

// Record expired or damaged stock (removes it from inventory with a ledger entry).
r.post('/writeoff', requirePerm('expiry.writeoff'), ah(async (req, res) => {
  const data = parse(z.object({
    batch_id: zs.posInt,
    quantity: zs.posInt,
    kind: z.enum(['expired', 'damaged']),
    note: zs.optText(300),
  }), req.body);
  const result = await db.tx(async (q) => {
    const b = (await q(
      `SELECT b.*, m.name, (b.expiry_date <= CURRENT_DATE) AS is_expired FROM batches b JOIN medicines m ON m.id = b.medicine_id WHERE b.id = $1`,
      [data.batch_id])).rows[0];
    if (!b) throw badRequest('Batch not found');
    if (data.kind === 'expired' && !b.is_expired) throw badRequest('This batch has not expired yet. Record it as damaged, or wait until it expires.');
    const reason = `${data.kind === 'expired' ? 'Expired stock' : 'Damaged stock'}${data.note ? ': ' + data.note : ''}`;
    const mv = await moveStock(q, { batchId: b.id, delta: -data.quantity, type: data.kind, reason, refType: 'writeoff', userId: req.user.id });
    await audit(q, req, `writeoff_${data.kind}`, 'batch', b.id, { medicine: b.name, batch_no: b.batch_no, quantity: data.quantity, note: data.note, value: b.purchase_price * data.quantity });
    return mv;
  });
  broadcast('inventory');
  syncAlerts();
  res.json(result);
}));

r.get('/writeoffs', requirePerm('expiry.view'), ah(async (req, res) => {
  const { page, pageSize, offset } = paging(req.query, 25);
  const total = (await db.one(`SELECT COUNT(*)::int AS n FROM stock_movements WHERE type IN ('expired','damaged')`)).n;
  const rows = await db.many(
    `SELECT sm.id, sm.type, -sm.quantity AS quantity, sm.reason, sm.created_at, (-sm.quantity * sm.unit_cost)::numeric(14,2) AS value,
       m.name AS medicine_name, m.id AS medicine_id, b.batch_no, b.expiry_date, u.name AS user_name
     FROM stock_movements sm JOIN medicines m ON m.id = sm.medicine_id JOIN batches b ON b.id = sm.batch_id LEFT JOIN users u ON u.id = sm.user_id
     WHERE sm.type IN ('expired','damaged') ORDER BY sm.created_at DESC LIMIT ${pageSize} OFFSET ${offset}`);
  res.json({ rows, total, page, pageSize });
}));

export default r;
