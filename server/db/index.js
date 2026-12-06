// Database access layer. Three ways to get a PostgreSQL database:
//  1. DATABASE_URL set            → your own PostgreSQL server or Supabase (node-postgres)
//  2. built-in "native" (default) → a real PostgreSQL server downloaded by npm (embedded-postgres),
//                                   started and stopped together with the app, data in ./data/<mode>-pg
//  3. built-in "wasm" (fallback)  → PGlite, PostgreSQL compiled to WebAssembly, data in ./data/<mode>-db
// All expose the same tiny interface: query(text, params) and tx(async (q) => ...).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, secretFile } from '../config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let driver = null; // { query, tx, close, kind, label }

const NUMERIC = 1700, INT8 = 20, DATE = 1082;
const parseNum = (v) => (v === null ? null : parseFloat(v));
const keepDate = (v) => v; // keep DATE columns as 'YYYY-MM-DD' strings (no timezone shifting)

async function pgModule() {
  const pg = (await import('pg')).default;
  pg.types.setTypeParser(NUMERIC, parseNum);
  pg.types.setTypeParser(INT8, (v) => parseInt(v, 10));
  pg.types.setTypeParser(DATE, keepDate);
  return pg;
}

async function initPg(url, kind, label) {
  const pg = await pgModule();
  const ssl = /sslmode=require|supabase\.co/.test(url) ? { rejectUnauthorized: false } : undefined;
  const pool = new pg.Pool({ connectionString: url, ssl, max: 10, options: `-c timezone=${config.timezone}` });
  await pool.query('SELECT 1');
  return {
    kind,
    label,
    query: (text, params) => pool.query(text, params),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn((t, p) => client.query(t, p));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

async function canConnect(url) {
  const pg = await pgModule();
  const c = new pg.Client({ connectionString: url, connectionTimeoutMillis: 2000 });
  try { await c.connect(); await c.end(); return true; } catch { return false; }
}

// ---- Built-in real PostgreSQL server (embedded-postgres) ----
async function initNative() {
  let EmbeddedPostgres;
  try {
    EmbeddedPostgres = (await import('embedded-postgres')).default;
  } catch {
    throw new Error('the bundled PostgreSQL package is not installed (run "npm install")');
  }
  const dir = config.nativeDbDir;
  const port = config.nativePort;
  const user = 'medishop';
  const password = secretFile('.pg-password');
  const adminUrl = `postgres://${user}:${encodeURIComponent(password)}@127.0.0.1:${port}/postgres`;
  const appUrl = `postgres://${user}:${encodeURIComponent(password)}@127.0.0.1:${port}/medishop`;
  const label = `built-in PostgreSQL server (port ${port}, data in ${dir})`;
  const errors = [];

  let server = null;
  // A server left running by an earlier run of the app (e.g. after a crash) is simply reused.
  if (!(await canConnect(adminUrl))) {
    server = new EmbeddedPostgres({
      databaseDir: dir,
      port,
      user,
      password,
      authMethod: 'scram-sha-256',
      persistent: true,
      initdbFlags: ['--encoding=UTF8', '--no-locale'],
      postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
      onLog: () => {},
      onError: (m) => errors.push(String(m?.message || m)),
    });
    if (!fs.existsSync(path.join(dir, 'PG_VERSION'))) {
      console.log('[db] First run: creating the PostgreSQL database files (takes a few seconds)...');
      fs.rmSync(dir, { recursive: true, force: true });
      await server.initialise();
    }
    try {
      await server.start();
    } catch (e) {
      // A leftover lock file from an unclean shutdown blocks start-up: remove it once and retry.
      const pid = path.join(dir, 'postmaster.pid');
      if (fs.existsSync(pid)) {
        fs.rmSync(pid, { force: true });
        await server.start();
      } else {
        const detail = errors.filter(Boolean).slice(-3).join(' | ');
        throw new Error(`${e.message}${detail ? ` — ${detail}` : ''}`);
      }
    }
  }
  const pg = await pgModule();
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  const exists = await admin.query(`SELECT 1 FROM pg_database WHERE datname = 'medishop'`);
  if (!exists.rowCount) await admin.query('CREATE DATABASE medishop');
  await admin.end();

  const d = await initPg(appUrl, 'native', label);
  const closePool = d.close;
  d.close = async () => {
    await closePool();
    if (server) await server.stop().catch(() => {});
  };
  return d;
}

// ---- PGlite (WebAssembly) ----
async function initPglite() {
  const { PGlite } = await import('@electric-sql/pglite');
  fs.mkdirSync(config.embeddedDbDir, { recursive: true });
  const db = await PGlite.create(config.embeddedDbDir, {
    parsers: { [NUMERIC]: parseNum, [INT8]: (v) => parseInt(v, 10), [DATE]: keepDate },
  });
  await db.exec(`SET TIME ZONE '${config.timezone}'`);
  return {
    kind: 'embedded',
    label: `embedded PostgreSQL (PGlite) at ${config.embeddedDbDir}`,
    query: (text, params) => db.query(text, params),
    tx: (fn) => db.transaction((t) => fn((text, params) => t.query(text, params))),
    close: () => db.close(),
  };
}

async function initBuiltIn() {
  const engine = config.dbEngine;
  const failures = [];
  if (engine === 'auto' || engine === 'native') {
    try {
      return await initNative();
    } catch (e) {
      failures.push(`Built-in PostgreSQL server: ${e.message}`);
      if (engine === 'native') throw startupHelp(failures);
      console.warn(`[db] Built-in PostgreSQL server could not start (${e.message}). Trying the WebAssembly database instead...`);
    }
  }
  try {
    return await initPglite();
  } catch (e) {
    failures.push(`WebAssembly database (PGlite): ${e.message}`);
    throw startupHelp(failures);
  }
}

function startupHelp(failures) {
  const tips = [];
  const all = failures.join(' ');
  if (/3221225781|3221225595|0xC0000135|dll/i.test(all)) {
    tips.push('Windows is missing the Microsoft Visual C++ runtime that PostgreSQL needs. Install it from https://aka.ms/vs/17/release/vc_redist.x64.exe, then run "npm run dev" again.');
  }
  if (/administrative permissions|run as root/i.test(all)) tips.push('Close this terminal and open a normal (not "Run as administrator") one.');
  if (/WebAssembly\.Memory|allocate memory/i.test(all)) tips.push('The fallback WebAssembly database could not reserve memory: close other heavy programs, or fix the built-in PostgreSQL server using the tips here.');
  if (process.arch === 'ia32') tips.push('You are running 32-bit Node.js. Install the 64-bit (x64) LTS version from https://nodejs.org and run "npm install" again.');
  tips.push('Make sure "npm install" finished without errors (it downloads the PostgreSQL server).');
  tips.push('Run the terminal as a normal user, not "Run as administrator" (PostgreSQL refuses to run with admin rights).');
  tips.push(`If port ${config.nativePort} is used by another program, set PG_PORT=<another port> in .env.`);
  tips.push('Or install PostgreSQL yourself and set DATABASE_URL in .env.');
  return new Error(`Could not start the database.\n  - ${failures.join('\n  - ')}\n\nHow to fix:\n  * ${tips.join('\n  * ')}`);
}

export async function initDb() {
  driver = config.databaseUrl
    ? await initPg(config.databaseUrl, 'postgres', 'PostgreSQL (DATABASE_URL)')
    : await initBuiltIn();
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await execMulti(schema);
  await migrateUsernames();
  await driver.query(
    `INSERT INTO app_meta (key, value) VALUES ('schema_version', '1') ON CONFLICT (key) DO NOTHING`
  );
  return driver;
}

export async function migrateUsernames() {
  const rows = (await driver.query(
    'SELECT id, email FROM users WHERE username IS NULL ORDER BY id'
  )).rows;
  for (const row of rows) {
    const prefix = String(row.email || '').split('@')[0].toLowerCase();
    const cleaned = prefix.replace(/[^a-z0-9._-]/g, '-').replace(/^[^a-z0-9]+/, '').slice(0, 32);
    const base = /^[a-z0-9]/.test(cleaned) && cleaned.length >= 3 ? cleaned : `user${row.id}`;
    let username = base;
    let suffix = 1;
    while ((await driver.query('SELECT 1 FROM users WHERE lower(username) = lower($1)', [username])).rowCount) {
      const ending = `-${suffix++}`;
      username = `${base.slice(0, 32 - ending.length)}${ending}`;
    }
    await driver.query('UPDATE users SET username = $1 WHERE id = $2', [username, row.id]);
  }
  await driver.query('ALTER TABLE users ALTER COLUMN username SET NOT NULL');
}

async function execMulti(sql) {
  // Split on semicolons at line ends (schema contains no function bodies).
  const statements = sql
    .split(/;\s*$/m)
    .map((s) => s.replace(/^\s*--.*$/gm, '').trim())
    .filter(Boolean);
  for (const s of statements) await driver.query(s);
}

export const db = {
  get kind() { return driver?.kind; },
  get label() { return driver?.label; },
  query: (text, params) => driver.query(text, params),
  async many(text, params) { return (await driver.query(text, params)).rows; },
  async one(text, params) { return (await driver.query(text, params)).rows[0] || null; },
  tx: (fn) => driver.tx(fn),
  close: () => driver?.close(),
};

// Helpers bound to a transaction's query function.
export function txHelpers(q) {
  return {
    q,
    many: async (t, p) => (await q(t, p)).rows,
    one: async (t, p) => (await q(t, p)).rows[0] || null,
  };
}
