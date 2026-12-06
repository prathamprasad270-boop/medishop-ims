import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');

const mode = (process.env.DATA_MODE || 'demo').toLowerCase();
if (!['demo', 'live'].includes(mode)) {
  throw new Error(`DATA_MODE must be "demo" or "live" (got "${mode}")`);
}

const dataDir = path.resolve(ROOT, process.env.DATA_DIR || 'data');
fs.mkdirSync(dataDir, { recursive: true });
const adminUsername = (process.env.ADMIN_USERNAME || 'admin').trim();
if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$/.test(adminUsername)) {
  throw new Error('ADMIN_USERNAME must be 3–32 characters: letters, numbers, dots, underscores or hyphens.');
}

export function secretFile(name, bytes = 24) {
  const file = path.join(dataDir, name);
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const value = crypto.randomBytes(bytes).toString('hex');
  fs.writeFileSync(file, value, { mode: 0o600 });
  return value;
}

// A JWT secret is required. If none is configured, generate one once and keep it in the data folder.
function loadSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 32) return process.env.JWT_SECRET;
  const file = path.join(dataDir, '.jwt-secret');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const secret = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

export const config = {
  port: Number(process.env.PORT || 4000),
  mode,
  isProd: process.env.NODE_ENV === 'production',
  timezone: process.env.TZ_NAME || 'Asia/Kolkata',
  databaseUrl: process.env.DATABASE_URL || '',
  dataDir,
  // Built-in database engine when DATABASE_URL is not set:
  //   auto   - a real PostgreSQL server bundled through npm (native), falling back to PGlite (WebAssembly)
  //   native - only the bundled PostgreSQL server
  //   wasm   - only PGlite
  dbEngine: (process.env.DB_ENGINE || 'auto').toLowerCase(),
  // Demo and live data never share a database: each mode gets its own database folder and port.
  nativeDbDir: path.join(dataDir, mode === 'demo' ? 'demo-pg' : 'pharmacy-pg'),
  nativePort: Number(process.env.PG_PORT || (mode === 'demo' ? 54329 : 54328)),
  embeddedDbDir: path.join(dataDir, mode === 'demo' ? 'demo-db' : 'pharmacy-db'),
  backupDir: path.resolve(ROOT, process.env.BACKUP_DIR || path.join('backups', mode)),
  jwtSecret: loadSecret(),
  sessionHours: Number(process.env.SESSION_HOURS || 10),
  adminUsername,
  adminPassword: process.env.ADMIN_PASSWORD || '',
};
