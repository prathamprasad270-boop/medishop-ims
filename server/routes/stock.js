import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { ah, parse, zs, audit, paging, broadcast, badRequest } from '../lib/core.js';
import { requirePerm } from '../middleware/auth.js';
import { moveStock, syncAlerts, notify } from '../lib/stock.js';
import { STOCK_CTE, STOCK_STATUS } from './medicines.js';

const r = Router();

r.get('/summary', requirePerm('stock.view'), ah(async (req, res) => {
  const row = await db.one(`WITH ${STOCK_CTE}
    SELECT COUNT(*)::int AS medicines,
      COALESCE(SUM(s.available),0)::int AS units,
      COUNT(*) FILTER (WHERE ${STOCK_STATUS} = 'low')::int AS low,
      COUNT(*) FILTER (WHERE ${STOCK_STATUS} = 'out')::int AS out,
      COALESCE(SUM(s.stock_value),0)::numeric(14,2) AS stock_value,
      COALESCE(SUM(s.expired_qty),0)::int AS expired_units
    FROM medicines m LEFT JOIN stock s ON s.medicine_id = m.id WHERE m.is_active`);
  res.json(row);
}));

// All batches (for adjustment pickers and batch-wise views)
r.get('/batches', requirePerm('stock.view', 'expiry.view'), ah(async (req, res) => {
  const params = [];
  const where = [];
  if (req.query.medicine_id) { params.push(Number(req.query.medicine_id)); where.push(`b.medicine_id = $${params.length}`); }
  if (req.query.q) { params.push(`%${req.query.q}%`); where.push(`(m.name ILIKE $${params.length} OR b.batch_no ILIKE $${params.length} OR m.code ILIKE $${params.length})`); }
  if (req.query.in_stock === '1') where.push('b.quantity > 0');
  const rows = await db.many(
    `SELECT b.*, m.name AS medicine_name, m.code AS medicine_code, (b.expiry_date - CURRENT_DATE)::int AS days_left
     FROM batches b JOIN medicines m ON m.id = b.medicine_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY m.name, b.expiry_date LIMIT 100`, params);
  res.json(rows);
}));

r.get('/movements', requirePerm('stock.view'), ah(async (req, res) => {
  const { page, pageSize, offset } = paging(req.query, 30);
  const params = [];
  const where = [];
  const add = (v) => { params.push(v); return `$${params.length}`; };
  if (req.query.type) {
    const types = String(req.query.type).split(',');
    where.push(`sm.type = ANY(${add(types)}::text[])`);
  }
  if (req.query.direction === 'in') where.push('sm.quantity > 0');
  if (req.query.direction === 'out') where.push('sm.quantity < 0');
  if (req.query.medicine_id) where.push(`sm.medicine_id = ${add(Number(req.query.medicine_id))}`);
  if (req.query.from) where.push(`sm.created_at >= ${add(req.query.from)}::date`);
  if (req.query.to) where.push(`sm.created_at < ${add(req.query.to)}::date + 1`);
  if (req.query.q) { const p = add(`%${req.query.q}%`); where.push(`(m.name ILIKE ${p} OR b.batch_no ILIKE ${p} OR sm.reason ILIKE ${p})`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from = `FROM stock_movements sm JOIN medicines m ON m.id = sm.medicine_id JOIN batches b ON b.id = sm.batch_id LEFT JOIN users u ON u.id = sm.user_id ${w}`;
  const total = (await db.one(`SELECT COUNT(*)::int AS n ${from}`, params)).n;
  const rows = await db.many(
    `SELECT sm.*, m.name AS medicine_name, m.code AS medicine_code, b.batch_no, u.name AS user_name ${from}
     ORDER BY sm.created_at DESC, sm.id DESC LIMIT ${pageSize} OFFSET ${offset}`, params);
  res.json({ rows, total, page, pageSize });
}));

r.post('/adjust', requirePerm('stock.adjust'), ah(async (req, res) => {
  const data = parse(z.object({
    batch_id: zs.posInt,
    direction: z.enum(['in', 'out']),
    quantity: zs.posInt.max(1_000_000),
    reason: zs.reqText(300),
  }), req.body);
  const result = await db.tx(async (q) => {
    const b = (await q('SELECT b.*, m.name FROM batches b JOIN medicines m ON m.id = b.medicine_id WHERE b.id = $1', [data.batch_id])).rows[0];
    if (!b) throw badRequest('Batch not found');
    const delta = data.direction === 'in' ? data.quantity : -data.quantity;
    const mv = await moveStock(q, { batchId: b.id, delta, type: data.direction === 'in' ? 'adjustment_in' : 'adjustment_out', reason: data.reason, refType: 'adjustment', userId: req.user.id });
    await audit(q, req, 'stock_adjust', 'batch', b.id, { medicine: b.name, batch_no: b.batch_no, delta, before: mv.before, after: mv.after, reason: data.reason });
    if (Math.abs(delta) >= 50) {
      await notify(q, { type: 'inventory', title: 'Large stock adjustment', message: `${req.user.name} adjusted ${b.name} (batch ${b.batch_no}) by ${delta > 0 ? '+' : ''}${delta}: ${data.reason}`, link: `/medicines/${b.medicine_id}` });
    }
    return mv;
  });
  broadcast('inventory');
  syncAlerts();
  res.json(result);
}));

export default r;
