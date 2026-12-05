// Stock engine: batch-aware (FEFO) allocation, stock ledger entries, bill calculation and alert syncing.
import { db } from '../db/index.js';
import { conflict, notFound, round2, badRequest, broadcast } from './core.js';
import { getSettings } from './settings.js';

// SQL fragment: a batch is sellable only if it expires strictly after today + safety margin.
export const SELLABLE = `b.expiry_date > CURRENT_DATE + $BLOCK::int`;

// Apply a signed quantity change to one batch and write the ledger row. Must run inside a transaction.
export async function moveStock(q, { batchId, delta, type, reason, refType, refId, userId }) {
  const r = await q('SELECT id, medicine_id, quantity, purchase_price FROM batches WHERE id = $1 FOR UPDATE', [batchId]);
  const batch = r.rows[0];
  if (!batch) throw notFound('Batch');
  const after = batch.quantity + delta;
  if (after < 0) {
    throw conflict(`Not enough stock in this batch (available ${batch.quantity}, requested ${-delta})`);
  }
  await q('UPDATE batches SET quantity = $1, updated_at = now() WHERE id = $2', [after, batchId]);
  await q(
    `INSERT INTO stock_movements (medicine_id, batch_id, type, quantity, balance_after, unit_cost, reference_type, reference_id, reason, user_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [batch.medicine_id, batchId, type, delta, after, batch.purchase_price, refType ?? null, refId ?? null, reason ?? null, userId ?? null]
  );
  return { before: batch.quantity, after, medicineId: batch.medicine_id };
}

// Allocate quantity across eligible batches, earliest expiry first (FEFO).
export async function allocateFefo(q, medicineId, quantity, { blockDays = 0, lock = false } = {}) {
  const r = await q(
    `SELECT b.* FROM batches b
     WHERE b.medicine_id = $1 AND b.quantity > 0 AND ${SELLABLE.replace('$BLOCK', '$2')}
     ORDER BY b.expiry_date ASC, b.id ASC ${lock ? 'FOR UPDATE' : ''}`,
    [medicineId, blockDays]
  );
  const available = r.rows.reduce((s, b) => s + b.quantity, 0);
  if (available < quantity) return { ok: false, available, allocations: [] };
  let remaining = quantity;
  const allocations = [];
  for (const b of r.rows) {
    if (remaining <= 0) break;
    const take = Math.min(b.quantity, remaining);
    allocations.push({ batch: b, quantity: take });
    remaining -= take;
  }
  return { ok: true, available, allocations };
}

// Compute a full bill (used for both the live quote and the final sale).
export async function computeBill(q, input, { lock = false } = {}) {
  const s = await getSettings(q);
  const maxDisc = Number(s.sales.max_discount_percent) || 0;
  const inclusive = !!s.tax.prices_include_gst;
  const blockDays = Number(s.sales.block_days_before_expiry) || 0;
  const rxSchedules = s.sales.prescription_required_schedules || [];

  // Merge duplicate medicine lines
  const merged = new Map();
  for (const it of input.items) {
    const prev = merged.get(it.medicine_id);
    merged.set(it.medicine_id, {
      medicine_id: it.medicine_id,
      quantity: (prev?.quantity || 0) + it.quantity,
      discount_percent: it.discount_percent ?? prev?.discount_percent ?? 0,
    });
  }

  const lines = [];
  const problems = [];
  let needsRx = false;
  for (const item of merged.values()) {
    const med = (await q('SELECT * FROM medicines WHERE id = $1', [item.medicine_id])).rows[0];
    if (!med) { problems.push({ medicine_id: item.medicine_id, message: 'Medicine not found' }); continue; }
    if (!med.is_active) { problems.push({ medicine_id: med.id, message: `${med.name} is deactivated` }); continue; }
    const dp = Number(item.discount_percent) || 0;
    if (dp < 0 || dp > maxDisc) {
      problems.push({ medicine_id: med.id, message: `Discount on ${med.name} exceeds the permitted ${maxDisc}%` });
      continue;
    }
    const alloc = await allocateFefo(q, med.id, item.quantity, { blockDays, lock });
    if (!alloc.ok) {
      problems.push({
        medicine_id: med.id,
        message: alloc.available === 0
          ? `${med.name} is out of stock (no unexpired batches)`
          : `Only ${alloc.available} unit(s) of ${med.name} available in unexpired batches`,
        available: alloc.available,
      });
      continue;
    }
    if (rxSchedules.includes(med.schedule)) needsRx = true;
    const rate = Number(med.gst_rate);
    for (const a of alloc.allocations) {
      const gross = round2(a.batch.selling_price * a.quantity);
      const discount = round2((gross * dp) / 100);
      const net = round2(gross - discount);
      let taxable, tax, total;
      if (inclusive) {
        taxable = round2(net / (1 + rate / 100));
        tax = round2(net - taxable);
        total = net;
      } else {
        taxable = net;
        tax = round2((net * rate) / 100);
        total = round2(net + tax);
      }
      lines.push({
        medicine_id: med.id,
        medicine_name: med.name,
        schedule: med.schedule,
        hsn_code: med.hsn_code,
        batch_id: a.batch.id,
        batch_no: a.batch.batch_no,
        expiry_date: a.batch.expiry_date,
        quantity: a.quantity,
        unit_price: Number(a.batch.selling_price),
        unit_cost: Number(a.batch.purchase_price),
        discount_percent: dp,
        gross,
        discount_amount: discount,
        gst_rate: rate,
        taxable_value: taxable,
        tax_amount: tax,
        line_total: total,
      });
    }
  }

  const sum = (k) => round2(lines.reduce((t, l) => t + l[k], 0));
  const subtotal = sum('gross');
  const discount_total = sum('discount_amount');
  const taxable_total = sum('taxable_value');
  const tax_total = sum('tax_amount');
  const raw = sum('line_total');
  const grand_total = Math.round(raw);
  const intra = s.tax.supply_type !== 'inter';
  const cgst = intra ? round2(tax_total / 2) : 0;
  return {
    lines,
    problems,
    needs_prescription: needsRx,
    prescription_schedules: rxSchedules,
    prices_include_gst: inclusive,
    max_discount_percent: maxDisc,
    totals: {
      subtotal,
      discount_total,
      taxable_total,
      cgst_total: cgst,
      sgst_total: intra ? round2(tax_total - cgst) : 0,
      igst_total: intra ? 0 : tax_total,
      tax_total,
      round_off: round2(grand_total - raw),
      grand_total,
    },
  };
}

// ---------- Alerts ----------
// Recomputes low-stock / out-of-stock / expiry alerts and reconciles them with the notifications table.
let syncing = null;
export function syncAlerts() {
  if (syncing) return syncing;
  syncing = doSync().catch((e) => console.error('[alerts] sync failed:', e.message)).finally(() => { syncing = null; });
  return syncing;
}

async function doSync() {
  const s = await getSettings();
  const notifyDays = Number(s.expiry.notify_within_days) || 30;
  const wanted = new Map();

  const meds = await db.many(`
    SELECT m.id, m.name, m.code, m.min_stock,
      COALESCE(SUM(b.quantity) FILTER (WHERE b.expiry_date > CURRENT_DATE), 0)::int AS available
    FROM medicines m LEFT JOIN batches b ON b.medicine_id = m.id
    WHERE m.is_active GROUP BY m.id`);
  for (const m of meds) {
    if (m.available === 0) {
      wanted.set(`out:${m.id}`, { type: 'out_of_stock', severity: 'critical', title: 'Out of stock', message: `${m.name} (${m.code}) has no sellable stock.`, link: `/medicines/${m.id}` });
    } else if (m.available <= m.min_stock) {
      wanted.set(`low:${m.id}`, { type: 'low_stock', severity: 'warning', title: 'Low stock', message: `${m.name} has ${m.available} left (minimum ${m.min_stock}).`, link: `/medicines/${m.id}` });
    }
  }

  const batches = await db.many(`
    SELECT b.id, b.batch_no, b.expiry_date, b.quantity, m.name, m.id AS medicine_id,
      (b.expiry_date - CURRENT_DATE)::int AS days_left
    FROM batches b JOIN medicines m ON m.id = b.medicine_id
    WHERE b.quantity > 0 AND b.expiry_date <= CURRENT_DATE + $1::int`, [notifyDays]);
  for (const b of batches) {
    if (b.days_left <= 0) {
      wanted.set(`expired:${b.id}`, { type: 'expired', severity: 'critical', title: 'Expired batch in stock', message: `${b.name} batch ${b.batch_no} expired on ${b.expiry_date} — ${b.quantity} unit(s) to write off.`, link: `/expiry?tab=expired` });
    } else {
      wanted.set(`expiring:${b.id}`, { type: 'expiring', severity: 'warning', title: 'Expiring soon', message: `${b.name} batch ${b.batch_no} expires in ${b.days_left} day(s) (${b.expiry_date}), ${b.quantity} unit(s).`, link: `/expiry` });
    }
  }

  const open = await db.many('SELECT id, alert_key, message FROM notifications WHERE resolved_at IS NULL AND alert_key IS NOT NULL');
  const openKeys = new Map(open.map((o) => [o.alert_key, o]));
  let changed = false;
  for (const [key, n] of wanted) {
    const existing = openKeys.get(key);
    if (!existing) {
      await db.query(
        `INSERT INTO notifications (alert_key, type, severity, title, message, link) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT DO NOTHING`,
        [key, n.type, n.severity, n.title, n.message, n.link]
      );
      changed = true;
    } else if (existing.message !== n.message) {
      await db.query('UPDATE notifications SET message = $1 WHERE id = $2', [n.message, existing.id]);
    }
  }
  const stale = open.filter((o) => !wanted.has(o.alert_key)).map((o) => o.id);
  if (stale.length) {
    await db.query('UPDATE notifications SET resolved_at = now() WHERE id = ANY($1::int[])', [stale]);
    changed = true;
  }
  if (changed) broadcast('notifications');
}

export async function notify(q, { type, severity = 'info', title, message, link }) {
  await q('INSERT INTO notifications (type, severity, title, message, link) VALUES ($1,$2,$3,$4,$5)', [type, severity, title, message, link ?? null]);
}

export function assertDates(mfg, exp) {
  if (mfg && exp && mfg >= exp) throw badRequest('Manufacturing date must be before expiry date');
}
