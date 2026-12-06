// Users, settings, audit log and backup/restore.
import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db } from '../db/index.js';
import { config } from '../config.js';
import { ah, parse, zs, audit, notFound, conflict, badRequest, paging, broadcast } from '../lib/core.js';
import { requirePerm } from '../middleware/auth.js';
import { passwordRule, usernameRule } from './auth.js';
import { getSettings, saveSetting, PERMISSIONS, DEFAULT_SETTINGS } from '../lib/settings.js';
import { createBackup, restoreBackup, writeBackupFile, listBackupFiles } from '../lib/backup.js';
import { syncAlerts } from '../lib/stock.js';

export const users = Router();
export const settings = Router();
export const auditLog = Router();
export const backup = Router();

// ---------------- Users ----------------
users.use(requirePerm('users.manage'));

users.get('/', ah(async (req, res) => {
  res.json(await db.many('SELECT id, name, username, role, is_active, registration_pending, must_change_password, last_login_at, created_at FROM users ORDER BY role, name'));
}));

const userSchema = z.object({
  name: zs.reqText(100),
  username: usernameRule,
  role: z.enum(['admin', 'pharmacist', 'staff']),
});

users.post('/', ah(async (req, res) => {
  const data = parse(userSchema.extend({ password: passwordRule }), req.body);
  const row = await db.tx(async (q) => {
    const dup = (await q('SELECT 1 FROM users WHERE lower(username) = lower($1)', [data.username])).rows[0];
    if (dup) throw conflict('That username is already taken');
    const hash = await bcrypt.hash(data.password, 11);
    const u = (await q(
      `INSERT INTO users (name, username, password_hash, role, must_change_password) VALUES ($1,$2,$3,$4,TRUE)
       RETURNING id, name, username, role, is_active`, [data.name, data.username, hash, data.role])).rows[0];
    await audit(q, req, 'create', 'user', u.id, { username: u.username, role: u.role });
    return u;
  });
  res.status(201).json(row);
}));

async function ensureAnotherAdmin(q, userId) {
  const n = (await q(`SELECT COUNT(*)::int AS n FROM users WHERE role = 'admin' AND is_active AND id <> $1`, [userId])).rows[0].n;
  if (n === 0) throw conflict('There must always be at least one active admin');
}

users.put('/:id', ah(async (req, res) => {
  const id = Number(req.params.id);
  const data = parse(userSchema.extend({ is_active: z.boolean() }), req.body);
  const row = await db.tx(async (q) => {
    const before = (await q('SELECT * FROM users WHERE id = $1', [id])).rows[0];
    if (!before) throw notFound('User');
    if (before.role === 'admin' && (data.role !== 'admin' || !data.is_active)) await ensureAnotherAdmin(q, id);
    if (id === req.user.id && !data.is_active) throw badRequest('You cannot deactivate your own account');
    const dup = (await q('SELECT 1 FROM users WHERE lower(username) = lower($1) AND id <> $2', [data.username, id])).rows[0];
    if (dup) throw conflict('That username is already taken');
    const u = (await q(
      `UPDATE users SET name=$2, username=$3, role=$4, is_active=$5,
       registration_pending=CASE WHEN $5 THEN FALSE ELSE registration_pending END,
       updated_at=now() WHERE id=$1 RETURNING id, name, username, role, is_active, registration_pending`,
      [id, data.name, data.username, data.role, data.is_active])).rows[0];
    await audit(q, req, 'update', 'user', id, {
      from: { username: before.username, role: before.role, active: before.is_active },
      to: { username: u.username, role: u.role, active: u.is_active },
    });
    return u;
  });
  res.json(row);
}));

users.post('/:id/reset-password', ah(async (req, res) => {
  const id = Number(req.params.id);
  const { password } = parse(z.object({ password: passwordRule }), req.body);
  await db.tx(async (q) => {
    const hash = await bcrypt.hash(password, 11);
    const u = (await q('UPDATE users SET password_hash=$2, must_change_password=TRUE, updated_at=now() WHERE id=$1 RETURNING username', [id, hash])).rows[0];
    if (!u) throw notFound('User');
    await audit(q, req, 'reset_password', 'user', id, { username: u.username });
  });
  res.json({ ok: true });
}));

// ---------------- Settings ----------------
settings.get('/', requirePerm('settings.manage'), ah(async (req, res) => {
  res.json({ settings: await getSettings(), permissions: PERMISSIONS });
}));

// Read-only subset that every signed-in user needs (shop name, expiry windows, tax mode, discount cap).
settings.get('/public', ah(async (req, res) => {
  const s = await getSettings();
  res.json({ shop: s.shop, expiry: s.expiry, tax: s.tax, sales: s.sales, invoice: s.invoice, alerts: s.alerts });
}));

const SECTION_SCHEMAS = {
  shop: z.object({
    name: zs.reqText(150), address: zs.text(300).default(''), city: zs.text(80).default(''), state: zs.text(80).default(''),
    state_code: z.string().trim().regex(/^(\d{2})?$/, 'Two-digit state code').default(''), pincode: z.string().trim().regex(/^(\d{6})?$/, 'Six-digit PIN code').default(''),
    phone: zs.text(30).default(''), email: zs.text(150).default(''),
    gstin: z.string().trim().toUpperCase().regex(/^([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])?$/, 'Invalid GSTIN format').default(''),
    drug_license_no: zs.text(80).default(''),
  }),
  invoice: z.object({
    prefix: z.string().trim().regex(/^[A-Z0-9-]{1,10}$/i, 'Letters, digits or dash (max 10)'),
    footer: zs.text(200).default(''), terms: zs.text(600).default(''), show_pharmacist: z.boolean().default(true),
  }),
  tax: z.object({
    prices_include_gst: z.boolean(),
    default_gst_rate: z.coerce.number().refine((v) => [0, 5, 12, 18, 28].includes(v), 'Must be 0, 5, 12, 18 or 28'),
    supply_type: z.enum(['intra', 'inter']),
  }),
  sales: z.object({
    max_discount_percent: z.coerce.number().min(0).max(100),
    block_days_before_expiry: z.coerce.number().int().min(0).max(365),
    prescription_required_schedules: z.array(z.enum(['G', 'H', 'H1', 'X'])),
  }),
  alerts: z.object({ default_min_stock: z.coerce.number().int().min(0).max(100000) }),
  expiry: z.object({
    windows: z.array(z.coerce.number().int().min(1).max(730)).min(1).max(6)
      .transform((a) => [...new Set(a)].sort((x, y) => x - y)),
    notify_within_days: z.coerce.number().int().min(1).max(730),
  }),
  backup: z.object({
    auto_enabled: z.boolean(),
    interval_hours: z.coerce.number().int().min(1).max(24 * 30),
    retention: z.coerce.number().int().min(1).max(365),
  }),
  permissions: z.object({
    pharmacist: z.array(z.string()).transform((a) => a.filter((p) => p in PERMISSIONS)),
    staff: z.array(z.string()).transform((a) => a.filter((p) => p in PERMISSIONS)),
  }),
};

settings.put('/:section', requirePerm('settings.manage'), ah(async (req, res) => {
  const section = req.params.section;
  const schema = SECTION_SCHEMAS[section];
  if (!schema) throw badRequest('Unknown settings section');
  if (section === 'permissions' && !req.user.permissions.includes('users.manage')) throw badRequest('Only user managers can change permissions');
  const value = parse(schema, req.body);
  await db.tx(async (q) => {
    await saveSetting(q, section, value, req.user.id);
    await audit(q, req, 'update', 'settings', section, value);
  });
  if (section === 'expiry' || section === 'alerts') syncAlerts();
  broadcast('settings');
  res.json((await getSettings())[section]);
}));

settings.post('/:section/reset', requirePerm('settings.manage'), ah(async (req, res) => {
  const section = req.params.section;
  if (!(section in DEFAULT_SETTINGS)) throw badRequest('Unknown settings section');
  await db.tx(async (q) => {
    await q('DELETE FROM settings WHERE key = $1', [section]);
    await audit(q, req, 'reset', 'settings', section);
  });
  const { loadSettings } = await import('../lib/settings.js');
  await loadSettings();
  broadcast('settings');
  res.json((await getSettings())[section]);
}));

// ---------------- Audit log ----------------
auditLog.get('/', requirePerm('audit.view'), ah(async (req, res) => {
  const { page, pageSize, offset } = paging(req.query, 50);
  const params = [];
  const where = [];
  const add = (v) => { params.push(v); return `$${params.length}`; };
  if (req.query.entity) where.push(`entity = ${add(req.query.entity)}`);
  if (req.query.user_id) where.push(`user_id = ${add(Number(req.query.user_id))}`);
  if (req.query.from) where.push(`created_at >= ${add(req.query.from)}::date`);
  if (req.query.to) where.push(`created_at < ${add(req.query.to)}::date + 1`);
  if (req.query.q) { const p = add(`%${req.query.q}%`); where.push(`(action ILIKE ${p} OR user_name ILIKE ${p} OR details::text ILIKE ${p})`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (await db.one(`SELECT COUNT(*)::int AS n FROM audit_logs ${w}`, params)).n;
  const rows = await db.many(`SELECT * FROM audit_logs ${w} ORDER BY created_at DESC, id DESC LIMIT ${pageSize} OFFSET ${offset}`, params);
  res.json({ rows, total, page, pageSize });
}));

// ---------------- Backup / restore ----------------
backup.use(requirePerm('backup.manage'));

backup.get('/', ah(async (req, res) => {
  const last = await db.one(`SELECT value FROM app_meta WHERE key = 'last_backup'`);
  res.json({ files: listBackupFiles(), last_backup: last?.value || null, directory: path.relative(process.cwd(), config.backupDir) || config.backupDir });
}));

backup.get('/download', ah(async (req, res) => {
  const data = await createBackup();
  await audit(db.query, req, 'download', 'backup', null);
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="medishop-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  res.send(JSON.stringify(data));
}));

backup.post('/run', ah(async (req, res) => {
  const file = await writeBackupFile('manual');
  await audit(db.query, req, 'create', 'backup', path.basename(file));
  res.json({ file: path.basename(file) });
}));

backup.get('/files/:name', ah(async (req, res) => {
  const name = path.basename(req.params.name);
  const full = path.join(config.backupDir, name);
  if (!name.startsWith('medishop-') || !fs.existsSync(full)) throw notFound('Backup file');
  res.download(full, name);
}));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 200 * 1024 * 1024 } });
backup.post('/restore', upload.single('file'), ah(async (req, res) => {
  if (!req.file) throw badRequest('Choose a backup file');
  if (req.body.confirm !== 'RESTORE') throw badRequest('Type RESTORE to confirm');
  let payload;
  try { payload = JSON.parse(req.file.buffer.toString('utf8')); } catch { throw badRequest('Backup file is not valid JSON'); }
  // Safety net: snapshot the current data before overwriting it.
  const safety = await writeBackupFile('pre-restore');
  const counts = await restoreBackup(payload);
  const { loadSettings } = await import('../lib/settings.js');
  await loadSettings();
  await audit(db.query, req, 'restore', 'backup', req.file.originalname, { counts, safety_copy: path.basename(safety) });
  syncAlerts();
  broadcast('inventory');
  res.json({ ok: true, counts, safety_copy: path.basename(safety) });
}));
