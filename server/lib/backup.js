// Full-database JSON backup / restore, plus the automatic backup schedule.
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../db/index.js';
import { config } from '../config.js';
import { getSettings } from './settings.js';
import { badRequest } from './core.js';

// Parent tables first (restore order).
export const TABLES = [
  'settings', 'counters', 'suppliers', 'medicines', 'batches', 'purchases', 'purchase_items',
  'sales', 'sale_items', 'stock_movements', 'notifications', 'audit_logs',
];

const USER_REFERENCE_FIELDS = {
  settings: ['updated_by'],
  medicines: ['created_by'],
  purchases: ['created_by', 'verified_by'],
  sales: ['user_id'],
  stock_movements: ['user_id'],
  audit_logs: ['user_id'],
};

export function removeUserDataFromBackups() {
  for (const { name } of listBackupFiles()) {
    const file = path.join(config.backupDir, name);
    let payload;
    try {
      payload = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new Error(`Could not sanitize backup ${name}: ${error.message}`);
    }
    if (!payload.tables || typeof payload.tables !== 'object') continue;
    delete payload.tables.users;
    for (const [table, fields] of Object.entries(USER_REFERENCE_FIELDS)) {
      for (const row of payload.tables[table] || []) {
        for (const field of fields) if (field in row) row[field] = null;
      }
    }
    fs.writeFileSync(file, JSON.stringify(payload));
  }
}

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
  for (const [table, fields] of Object.entries(USER_REFERENCE_FIELDS)) {
    for (const row of payload.tables[table] || []) {
      for (const field of fields) if (field in row) row[field] = null;
    }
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
