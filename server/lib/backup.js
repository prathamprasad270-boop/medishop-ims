// Full-database JSON backup / restore, plus the automatic backup schedule.
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../db/index.js';
import { config } from '../config.js';
import { getSettings } from './settings.js';
import { badRequest } from './core.js';

// Parent tables first (restore order).
export const TABLES = [
  'users', 'settings', 'counters', 'suppliers', 'medicines', 'batches', 'purchases', 'purchase_items',
  'sales', 'sale_items', 'stock_movements', 'notifications', 'audit_logs',
];

export async function createBackup() {
  const tables = {};
  for (const t of TABLES) tables[t] = await db.many(`SELECT * FROM ${t} ORDER BY 1`);
  return {
    app: 'medishop-ims',
    format: 1,
    data_mode: config.mode,
    created_at: new Date().toISOString(),
    tables,
  };
}

export async function restoreBackup(payload) {
  if (!payload || payload.app !== 'medishop-ims' || payload.format !== 1 || typeof payload.tables !== 'object') {
    throw badRequest('This file is not a MediShop IMS backup');
  }
  if (!Array.isArray(payload.tables.users) || !payload.tables.users.some((u) => u.role === 'admin' && u.is_active)) {
    throw badRequest('Backup has no active admin user; refusing to restore');
  }
  const usernames = new Set(payload.tables.users.map((user) => String(user.username || '').toLowerCase()).filter(Boolean));
  for (const user of payload.tables.users) {
    if (user.username) continue;
    const prefix = String(user.email || '').split('@')[0].toLowerCase();
    const cleaned = prefix.replace(/[^a-z0-9._-]/g, '-').replace(/^[^a-z0-9]+/, '').slice(0, 32);
    const base = /^[a-z0-9]/.test(cleaned) && cleaned.length >= 3 ? cleaned : `user${user.id}`;
    let username = base;
    let suffix = 1;
    while (usernames.has(username.toLowerCase())) {
      const ending = `-${suffix++}`;
      username = `${base.slice(0, 32 - ending.length)}${ending}`;
    }
    usernames.add(username.toLowerCase());
    user.username = username;
  }
  const meta = {};
  for (const t of TABLES) {
    const cols = await db.many(
      `SELECT column_name, data_type FROM information_schema.columns WHERE table_name = $1 AND table_schema = current_schema()`, [t]);
    meta[t] = new Map(cols.map((c) => [c.column_name, c.data_type]));
  }
  await db.tx(async (q) => {
    await q(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`);
    for (const t of TABLES) {
      const rows = payload.tables[t] || [];
      if (!rows.length) continue;
      const cols = Object.keys(rows[0]).filter((c) => meta[t].has(c));
      for (let i = 0; i < rows.length; i += 200) {
        const chunk = rows.slice(i, i + 200);
        const params = [];
        const values = chunk.map((row) => `(${cols.map((c) => {
          let v = row[c];
          if (v !== null && v !== undefined && meta[t].get(c) === 'jsonb') v = JSON.stringify(v);
          params.push(v ?? null);
          return `$${params.length}`;
        }).join(',')})`);
        await q(`INSERT INTO ${t} (${cols.join(',')}) VALUES ${values.join(',')}`, params);
      }
      if (meta[t].has('id')) {
        await q(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), COALESCE((SELECT MAX(id) FROM ${t}), 1), (SELECT MAX(id) IS NOT NULL FROM ${t}))`);
      }
    }
  });
  return Object.fromEntries(TABLES.map((t) => [t, (payload.tables[t] || []).length]));
}

export async function writeBackupFile(label = 'auto') {
  fs.mkdirSync(config.backupDir, { recursive: true });
  const data = await createBackup();
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
  const file = path.join(config.backupDir, `medishop-${label}-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify(data));
  await prune();
  await db.query(`INSERT INTO app_meta (key, value) VALUES ('last_backup', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [new Date().toISOString()]);
  return file;
}

async function prune() {
  const s = await getSettings();
  const keep = Math.max(1, Number(s.backup.retention) || 14);
  const files = listBackupFiles();
  for (const f of files.slice(keep)) fs.rmSync(path.join(config.backupDir, f.name), { force: true });
}

export function listBackupFiles() {
  if (!fs.existsSync(config.backupDir)) return [];
  return fs.readdirSync(config.backupDir)
    .filter((f) => f.startsWith('medishop-') && f.endsWith('.json'))
    .map((name) => { const st = fs.statSync(path.join(config.backupDir, name)); return { name, size: st.size, created_at: st.mtime }; })
    .sort((a, b) => b.created_at - a.created_at);
}

export function startBackupSchedule() {
  const tick = async () => {
    try {
      const s = await getSettings();
      if (!s.backup.auto_enabled) return;
      const last = await db.one(`SELECT value FROM app_meta WHERE key = 'last_backup'`);
      const due = !last || Date.now() - new Date(last.value).getTime() >= (Number(s.backup.interval_hours) || 24) * 3600 * 1000;
      if (due) {
        const f = await writeBackupFile('auto');
        console.log(`[backup] wrote ${path.basename(f)}`);
      }
    } catch (e) {
      console.error('[backup] automatic backup failed:', e.message);
    }
  };
  setTimeout(tick, 15_000);
  return setInterval(tick, 30 * 60 * 1000);
}
