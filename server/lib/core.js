// Shared helpers: errors, validation, rounding, numbering, audit trail, live events.
import { z } from 'zod';
import { db } from '../db/index.js';

// ---------- Errors ----------
export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}
export const badRequest = (msg, d) => new HttpError(400, msg, d);
export const notFound = (what = 'Record') => new HttpError(404, `${what} not found`);
export const conflict = (msg, d) => new HttpError(409, msg, d);
export const forbidden = (msg = 'You do not have permission for this action') => new HttpError(403, msg);

export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------- Validation ----------
export function parse(schema, data) {
  const r = schema.safeParse(data);
  if (!r.success) {
    const fields = {};
    for (const issue of r.error.issues) {
      const key = issue.path.join('.') || '_';
      if (!fields[key]) fields[key] = issue.message;
    }
    const first = Object.entries(fields)[0];
    throw new HttpError(422, first ? `${first[0]}: ${first[1]}` : 'Invalid input', { fields });
  }
  return r.data;
}

// Reusable zod pieces
const emptyToNull = (v) => (v === '' || v === undefined ? null : v);
export const zs = {
  text: (max = 200) => z.string().trim().max(max),
  reqText: (max = 200) => z.string().trim().min(1, 'Required').max(max),
  optText: (max = 500) => z.preprocess(emptyToNull, z.string().trim().max(max).nullable()).optional(),
  money: z.coerce.number().min(0, 'Must be 0 or more').max(10_000_000).transform((n) => round2(n)),
  int: z.coerce.number().int('Must be a whole number'),
  posInt: z.coerce.number().int('Must be a whole number').positive('Must be greater than 0'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  optDate: z.preprocess(emptyToNull, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').nullable()).optional(),
  optId: z.preprocess(emptyToNull, z.coerce.number().int().positive().nullable()).optional(),
  gstin: z.preprocess(
    emptyToNull,
    z.string().trim().toUpperCase()
      .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'Invalid GSTIN format').nullable()
  ).optional(),
  phone: z.preprocess(emptyToNull, z.string().trim().regex(/^[+0-9 ()-]{7,20}$/, 'Invalid phone number').nullable()).optional(),
  email: z.preprocess(emptyToNull, z.string().trim().email('Invalid email').nullable()).optional(),
};

// ---------- Numbers & dates ----------
export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export function todayStr(tz) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

// Indian financial year label, e.g. 2026-27 (April–March)
export function financialYear(tz) {
  const [y, m] = todayStr(tz).split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

// Atomic counters for invoice / purchase / ID numbers (must be called inside a transaction).
export async function nextCounter(q, name) {
  const r = await q(
    `INSERT INTO counters (name, value) VALUES ($1, 1)
     ON CONFLICT (name) DO UPDATE SET value = counters.value + 1 RETURNING value`,
    [name]
  );
  return r.rows[0].value;
}

// ---------- Audit trail ----------
export async function audit(q, req, action, entity, entityId, details) {
  await q(
    `INSERT INTO audit_logs (user_id, user_name, action, entity, entity_id, details, ip)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      req?.user?.id ?? null,
      req?.user?.name ?? 'system',
      action,
      entity,
      entityId == null ? null : String(entityId),
      details ? JSON.stringify(details) : null,
      req?.ip ?? null,
    ]
  );
}

// ---------- Live updates (Server-Sent Events) ----------
const clients = new Set();
export function sseHandler(req, res) {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write('event: hello\ndata: {}\n\n');
  clients.add(res);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { clearInterval(ping); clients.delete(res); });
}
export function broadcast(topic, payload = {}) {
  const msg = `event: change\ndata: ${JSON.stringify({ topic, ...payload, at: Date.now() })}\n\n`;
  for (const c of clients) c.write(msg);
}

// ---------- Pagination ----------
export function paging(query, defSize = 25) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const pageSize = Math.min(200, Math.max(1, parseInt(query.pageSize, 10) || defSize));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export { db };
