// Dashboard, notifications, global search and reports.
import { Router } from 'express';
import { db } from '../db/index.js';
import { ah, badRequest, forbidden, todayStr, broadcast } from '../lib/core.js';
import { can } from '../middleware/auth.js';
import { config } from '../config.js';
import { getSettings } from '../lib/settings.js';
import { REPORTS, runReport } from '../lib/reports.js';
import { reportPdf, reportXlsx } from '../lib/exporters.js';
import { STOCK_CTE, STOCK_STATUS } from './medicines.js';

export const dashboard = Router();
export const notifications = Router();
export const search = Router();
export const reports = Router();

// ---------------- Dashboard ----------------
dashboard.get('/', ah(async (req, res) => {
  const u = req.user;
  const s = await getSettings();
  const windows = s.expiry.windows;
  const nearDays = Math.max(...windows);
  const out = { financial: can(u, 'sales.view') };

  out.stock = await db.one(`WITH ${STOCK_CTE}
    SELECT COUNT(*)::int AS medicines, COALESCE(SUM(s.available),0)::int AS units,
      COUNT(*) FILTER (WHERE ${STOCK_STATUS} = 'low')::int AS low,
      COUNT(*) FILTER (WHERE ${STOCK_STATUS} = 'out')::int AS out,
      COUNT(*) FILTER (WHERE ${STOCK_STATUS} = 'ok')::int AS ok,
      COALESCE(SUM(s.stock_value),0)::numeric(14,2) AS value
    FROM medicines m LEFT JOIN stock s ON s.medicine_id = m.id WHERE m.is_active`);
  out.expiry = await db.one(`
    SELECT COUNT(*) FILTER (WHERE expiry_date > CURRENT_DATE AND expiry_date <= CURRENT_DATE + $1::int)::int AS near_batches,
      COALESCE(SUM(quantity) FILTER (WHERE expiry_date > CURRENT_DATE AND expiry_date <= CURRENT_DATE + $1::int),0)::int AS near_units,
      COUNT(*) FILTER (WHERE expiry_date <= CURRENT_DATE)::int AS expired_batches,
      COALESCE(SUM(quantity) FILTER (WHERE expiry_date <= CURRENT_DATE),0)::int AS expired_units,
      COALESCE(SUM(quantity * purchase_price) FILTER (WHERE expiry_date <= CURRENT_DATE),0)::numeric(14,2) AS expired_value
    FROM batches WHERE quantity > 0`, [nearDays]);
  out.expiry.near_days = nearDays;
  out.suppliers = (await db.one('SELECT COUNT(*)::int AS n FROM suppliers WHERE is_active')).n;
  out.pendingPurchases = (await db.one(`SELECT COUNT(*)::int AS n FROM purchases WHERE status = 'pending'`)).n;

  // Category distribution (by number of medicines and units available)
  out.categories = await db.many(`WITH ${STOCK_CTE}
    SELECT m.category, COUNT(*)::int AS medicines, COALESCE(SUM(s.available),0)::int AS units
    FROM medicines m LEFT JOIN stock s ON s.medicine_id = m.id WHERE m.is_active GROUP BY m.category ORDER BY medicines DESC`);

  out.recentMedicines = await db.many(`WITH ${STOCK_CTE}
    SELECT m.id, m.code, m.name, m.category, m.created_at, COALESCE(s.available,0) AS available
    FROM medicines m LEFT JOIN stock s ON s.medicine_id = m.id ORDER BY m.created_at DESC, m.id DESC LIMIT 6`);

  if (out.financial) {
    out.sales = await db.one(`
      SELECT COALESCE(SUM(grand_total) FILTER (WHERE created_at >= CURRENT_DATE),0)::numeric(14,2) AS today,
        COUNT(*) FILTER (WHERE created_at >= CURRENT_DATE)::int AS today_count,
        COALESCE(SUM(grand_total) FILTER (WHERE created_at >= CURRENT_DATE - 1 AND created_at < CURRENT_DATE),0)::numeric(14,2) AS yesterday,
        COALESCE(SUM(grand_total) FILTER (WHERE created_at >= date_trunc('month', CURRENT_DATE)),0)::numeric(14,2) AS month,
        COUNT(*) FILTER (WHERE created_at >= date_trunc('month', CURRENT_DATE))::int AS month_count,
        COALESCE(SUM(grand_total) FILTER (WHERE created_at >= date_trunc('month', CURRENT_DATE) - interval '1 month'
            AND created_at < date_trunc('month', CURRENT_DATE) - interval '1 month' + (CURRENT_DATE - date_trunc('month', CURRENT_DATE)) + interval '1 day'),0)::numeric(14,2) AS last_month_to_date
      FROM sales WHERE status = 'completed'`);
    out.dailySales = await db.many(`
      SELECT d::date AS day, COALESCE(SUM(s.grand_total),0)::numeric(14,2) AS total, COUNT(s.id)::int AS invoices
      FROM generate_series(CURRENT_DATE - 13, CURRENT_DATE, interval '1 day') d
      LEFT JOIN sales s ON s.status = 'completed' AND s.created_at >= d AND s.created_at < d + interval '1 day'
      GROUP BY d ORDER BY d`);
    out.monthlyRevenue = await db.many(`
      SELECT to_char(m, 'YYYY-MM') AS month,
        COALESCE((SELECT SUM(grand_total) FROM sales s WHERE s.status='completed' AND s.created_at >= m AND s.created_at < m + interval '1 month'),0)::numeric(14,2) AS revenue,
        COALESCE((SELECT SUM(si.taxable_value - si.quantity * si.unit_cost) FROM sale_items si JOIN sales s ON s.id = si.sale_id
           WHERE s.status='completed' AND s.created_at >= m AND s.created_at < m + interval '1 month'),0)::numeric(14,2) AS profit
      FROM generate_series(date_trunc('month', CURRENT_DATE) - interval '11 months', date_trunc('month', CURRENT_DATE), interval '1 month') m
      ORDER BY m`);
    out.recentSales = await db.many(`
      SELECT s.id, s.invoice_no, s.customer_name, s.grand_total, s.payment_method, s.status, s.created_at,
        (SELECT COUNT(*)::int FROM sale_items si WHERE si.sale_id = s.id) AS lines
      FROM sales s ORDER BY s.created_at DESC, s.id DESC LIMIT 6`);
  }
  out.recentMovements = await db.many(`
    SELECT sm.id, sm.type, sm.quantity, sm.created_at, m.name AS medicine_name, m.id AS medicine_id, b.batch_no, u.name AS user_name
    FROM stock_movements sm JOIN medicines m ON m.id = sm.medicine_id JOIN batches b ON b.id = sm.batch_id LEFT JOIN users u ON u.id = sm.user_id
    ORDER BY sm.created_at DESC, sm.id DESC LIMIT 8`);
  out.alerts = await db.many(`
    SELECT * FROM notifications WHERE resolved_at IS NULL AND alert_key IS NOT NULL
    ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, created_at DESC LIMIT 8`);
  out.today = todayStr(config.timezone);
  res.json(out);
}));

// ---------------- Notifications ----------------
notifications.get('/', ah(async (req, res) => {
  const filter = req.query.filter || 'open';
  const where = filter === 'unread' ? 'WHERE NOT is_read AND resolved_at IS NULL' : filter === 'all' ? '' : 'WHERE resolved_at IS NULL';
  const rows = await db.many(`SELECT * FROM notifications ${where} ORDER BY is_read, CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, created_at DESC LIMIT 200`);
  const counts = await db.one(`SELECT COUNT(*) FILTER (WHERE NOT is_read AND resolved_at IS NULL)::int AS unread,
    COUNT(*) FILTER (WHERE resolved_at IS NULL)::int AS open,
    COUNT(*) FILTER (WHERE resolved_at IS NULL AND severity = 'critical')::int AS critical FROM notifications`);
  res.json({ rows, counts });
}));

notifications.post('/:id/read', ah(async (req, res) => {
  await db.query('UPDATE notifications SET is_read = TRUE WHERE id = $1', [Number(req.params.id)]);
  broadcast('notifications');
  res.json({ ok: true });
}));

notifications.post('/read-all', ah(async (req, res) => {
  await db.query('UPDATE notifications SET is_read = TRUE WHERE NOT is_read');
  broadcast('notifications');
  res.json({ ok: true });
}));

// Dismiss event-type notifications (stock alerts clear themselves when the problem is fixed).
notifications.post('/:id/dismiss', ah(async (req, res) => {
  await db.query('UPDATE notifications SET is_read = TRUE, resolved_at = now() WHERE id = $1 AND alert_key IS NULL', [Number(req.params.id)]);
  broadcast('notifications');
  res.json({ ok: true });
}));

// ---------------- Global search ----------------
search.get('/', ah(async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ medicines: [], batches: [], suppliers: [] });
  const like = `%${q}%`;
  const result = { medicines: [], batches: [], suppliers: [] };
  if (can(req.user, 'inventory.view') || can(req.user, 'stock.view')) {
    result.medicines = await db.many(`WITH ${STOCK_CTE}
      SELECT m.id, m.code, m.name, m.generic_name, m.category, m.is_active, COALESCE(s.available,0) AS available
      FROM medicines m LEFT JOIN stock s ON s.medicine_id = m.id
      WHERE m.name ILIKE $1 OR m.generic_name ILIKE $1 OR m.brand_name ILIKE $1 OR m.code ILIKE $1 OR m.barcode = $2
      ORDER BY m.is_active DESC, lower(m.name) LIMIT 8`, [like, q]);
    result.batches = await db.many(`
      SELECT b.id, b.batch_no, b.expiry_date, b.quantity, m.id AS medicine_id, m.name AS medicine_name
      FROM batches b JOIN medicines m ON m.id = b.medicine_id WHERE b.batch_no ILIKE $1 ORDER BY b.expiry_date LIMIT 6`, [like]);
  }
  if (can(req.user, 'suppliers.view')) {
    result.suppliers = await db.many(`
      SELECT id, code, name, phone FROM suppliers WHERE name ILIKE $1 OR code ILIKE $1 OR gstin ILIKE $1 OR contact_person ILIKE $1
      ORDER BY name LIMIT 5`, [like]);
  }
  res.json(result);
}));

// ---------------- Reports ----------------
function allowedReports(user) {
  if (!can(user, 'reports.view') && !can(user, 'reports.financial')) return [];
  return Object.entries(REPORTS)
    .filter(([, d]) => (d.financial ? can(user, 'reports.financial') : can(user, 'reports.view') || can(user, 'reports.financial')))
    .map(([key, d]) => ({ key, label: d.label, group: d.group, dated: d.dated, dateLabel: d.dateLabel || null }));
}

reports.get('/', ah(async (req, res) => res.json(allowedReports(req.user))));

reports.get('/:type', ah(async (req, res) => {
  const type = req.params.type;
  if (!allowedReports(req.user).some((r) => r.key === type)) throw forbidden('You do not have access to this report');
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const today = todayStr(config.timezone);
  const from = re.test(req.query.from || '') ? req.query.from : today.slice(0, 8) + '01';
  const to = re.test(req.query.to || '') ? req.query.to : today;
  if (from > to) throw badRequest('"From" date must be on or before "To" date');
  const report = await runReport(type, { from, to });
  const s = await getSettings();
  const fmt = req.query.format;
  if (fmt === 'pdf') {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${type}-${report.from || today}.pdf"`);
    return reportPdf(res, report, s.shop);
  }
  if (fmt === 'xlsx') return reportXlsx(res, report, s.shop);
  res.json(report);
}));
