// End-to-end API tests for the core inventory workflow and business rules.
// Runs against a throwaway demo database (or DATABASE_URL if TEST_DATABASE_URL is set).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'msims-test-'));
process.env.DATA_MODE = 'demo';
process.env.DATA_DIR = tmp;
process.env.BACKUP_DIR = path.join(tmp, 'backups');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || '';
process.env.PG_PORT = String(56000 + Math.floor(Math.random() * 2000));

const { initDb, db, migrateUsernames } = await import('../server/db/index.js');
const { bootstrap } = await import('../server/seed/bootstrap.js');
const { createApp } = await import('../server/app.js');
const { config } = await import('../server/config.js');

let server, base;
const jar = {};

async function call(who, method, url, body, { raw = false, headers = {} } = {}) {
  const h = { 'X-Requested-With': 'MediShop', ...headers };
  if (jar[who]) h.Cookie = jar[who];
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(base + url, { method, headers: h, body: payload });
  const set = res.headers.get('set-cookie');
  if (set) jar[who] = set.split(';')[0];
  if (raw) return res;
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  return { status: res.status, data };
}
const login = (who, username, password) => call(who, 'POST', '/api/auth/login', { username, password });
const plus = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

let supplierId, medId, batchA, batchB, batchC, saleId;

before(async () => {
  await initDb();
  await bootstrap();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server?.close();
  await db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('one-time migration removes accounts but preserves pharmacy data and sanitizes app backups', async () => {
  const before = {
    medicines: (await db.one('SELECT COUNT(*)::int AS n FROM medicines')).n,
    sales: (await db.one('SELECT COUNT(*)::int AS n FROM sales')).n,
  };
  await db.query(
    `INSERT INTO users (name, username, password_hash, role) VALUES
      ('Old administrator', 'oldadmin', $1, 'admin'),
      ('Old staff', 'oldstaff', $1, 'staff')`,
    [await bcrypt.hash('OldPassword123', 10)]
  );
  fs.mkdirSync(config.backupDir, { recursive: true });
  const oldBackupPath = path.join(config.backupDir, 'medishop-old.json');
  fs.writeFileSync(oldBackupPath, JSON.stringify({
    app: 'medishop-ims',
    format: 1,
    tables: {
      users: [{ id: 1, username: 'oldadmin', password_hash: 'old-hash' }],
      sales: [{ user_id: 1 }],
    },
  }));
  await db.query("DELETE FROM app_meta WHERE key = 'single_owner_reset_v1'");
  await bootstrap();
  assert.equal((await db.one('SELECT COUNT(*)::int AS n FROM users')).n, 0);
  assert.deepEqual({
    medicines: (await db.one('SELECT COUNT(*)::int AS n FROM medicines')).n,
    sales: (await db.one('SELECT COUNT(*)::int AS n FROM sales')).n,
  }, before);
  const sanitized = JSON.parse(fs.readFileSync(oldBackupPath, 'utf8'));
  assert.equal(Object.hasOwn(sanitized.tables, 'users'), false);
  assert.equal(sanitized.tables.sales[0].user_id, null);
  fs.rmSync(oldBackupPath, { force: true });

  await db.query(
    `INSERT INTO settings (key, value) VALUES ('permissions', $1::jsonb)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [JSON.stringify({ staff: ['inventory.manage', 'sales.create'] })]
  );
  const owner = await call('admin', 'POST', '/api/auth/register', { username: 'admin', password: 'Admin@123' });
  assert.equal(owner.status, 201);
  for (const [name, username, password, role] of [
    ['Test pharmacist', 'pharmacist', 'Pharma@123', 'pharmacist'],
    ['Test staff', 'staff', 'Staff@123', 'staff'],
  ]) {
    await db.query(
      'INSERT INTO users (name, username, password_hash, role) VALUES ($1,$2,$3,$4)',
      [name, username, await bcrypt.hash(password, 10), role]
    );
  }
  assert.equal((await login('pharm', 'pharmacist', 'Pharma@123')).status, 200);
  assert.equal((await login('staff', 'staff', 'Staff@123')).status, 200);
});

test('authentication and CSRF header', async () => {
  assert.equal((await login('x', 'admin', 'wrong-pass1')).status, 401);
  assert.equal((await call('email-login', 'POST', '/api/auth/login', { username: 'admin@demo.pharmacy', password: 'Admin@123' })).status, 422);
  const me = await call('admin', 'GET', '/api/auth/me');
  assert.equal(me.data.user.role, 'admin');
  assert.equal(me.data.user.username, 'admin');
  assert.equal(me.data.app.mode, 'demo');
  const noHeader = await fetch(base + '/api/auth/logout', { method: 'POST' });
  assert.equal(noHeader.status, 403);
  assert.equal((await call('anon', 'GET', '/api/medicines')).status, 401);
});

test('legacy email accounts migrate to unique usernames', async () => {
  await db.query('ALTER TABLE users ALTER COLUMN username DROP NOT NULL');
  await db.query(
    `INSERT INTO users (name, username, email, password_hash, role, is_active)
     VALUES ('Legacy One', NULL, 'legacy@old.test', 'unused', 'staff', FALSE),
            ('Legacy Two', NULL, 'legacy@another.test', 'unused', 'staff', FALSE)`
  );
  await migrateUsernames();
  const rows = await db.many("SELECT username FROM users WHERE email IN ('legacy@old.test', 'legacy@another.test') ORDER BY id");
  assert.deepEqual(rows.map((u) => u.username), ['legacy', 'legacy-1']);
});

test('additional self-registration creates an active limited-access account', async () => {
  const me = await call('admin', 'GET', '/api/auth/me');
  assert.equal(me.data.user.username, 'admin');
  assert.equal((await call('owner-status', 'GET', '/api/health')).data.setupRequired, false);
  const signup = await call('new-user', 'POST', '/api/auth/register', {
    username: 'secondowner', password: 'Welcome123',
  });
  assert.equal(signup.status, 201);
  const newUser = await call('new-user', 'GET', '/api/auth/me');
  assert.equal(newUser.data.user.username, 'secondowner');
  assert.equal(newUser.data.user.role, 'staff');
  assert.ok(newUser.data.user.permissions.includes('inventory.view'));
  assert.equal(newUser.data.user.permissions.includes('inventory.manage'), false);
  assert.equal(newUser.data.user.permissions.includes('sales.create'), false);
  const stored = await db.one("SELECT is_active, registration_pending FROM users WHERE username = 'secondowner'");
  assert.equal(stored.is_active, true);
  assert.equal(stored.registration_pending, false);
  assert.equal((await call('duplicate-user', 'POST', '/api/auth/register', {
    username: 'secondowner', password: 'Welcome123',
  })).status, 409);
  assert.equal((await call('invalid-user', 'POST', '/api/auth/register', {
    username: 'invalid-name', password: 'Welcome123',
  })).status, 422);
  assert.equal((await call('admin', 'GET', '/api/users')).status, 404);
});

test('role-based access control', async () => {
  assert.equal((await call('staff', 'GET', '/api/medicines')).status, 200);
  assert.equal((await call('staff', 'POST', '/api/sales/quote', { items: [{ medicine_id: 1, quantity: 1 }] })).status, 403);
  assert.equal((await call('staff', 'GET', '/api/reports/profit')).status, 403);
  assert.equal((await call('pharm', 'GET', '/api/users')).status, 404);
  assert.equal((await call('pharm', 'POST', '/api/medicines', {})).status, 403);
  const dash = await call('staff', 'GET', '/api/dashboard');
  assert.equal(dash.status, 200);
  assert.equal(dash.data.financial, false);
  assert.equal(dash.data.sales, undefined, 'staff must not see sales figures');
});

test('create supplier and medicine with validation', async () => {
  const bad = await call('admin', 'POST', '/api/suppliers', { name: 'X', gstin: 'NOTAGSTIN' });
  assert.equal(bad.status, 422);
  const s = await call('admin', 'POST', '/api/suppliers', { name: 'Test Distributor', phone: '+91 90000 00000', gstin: '27ABCDE1234F1Z5' });
  assert.equal(s.status, 201);
  supplierId = s.data.id;
  const m = await call('admin', 'POST', '/api/medicines', {
    name: 'Testamol 500', generic_name: 'Testamol', category: 'Test', gst_rate: 12, purchase_price: 10, selling_price: 20,
    min_stock: 5, supplier_id: supplierId, schedule: 'OTC',
    initial_batch: { batch_no: 'A1', expiry_date: plus(10), purchase_price: 10, selling_price: 20, quantity: 5 },
  });
  assert.equal(m.status, 201, JSON.stringify(m.data));
  medId = m.data.id;
  assert.match(m.data.code, /^MED-\d{4}$/);
  const b2 = await call('pharm', 'POST', `/api/medicines/${medId}/batches`, { batch_no: 'B1', expiry_date: plus(200), purchase_price: 11, selling_price: 22, quantity: 10 });
  assert.equal(b2.status, 201);
  const b3 = await call('pharm', 'POST', `/api/medicines/${medId}/batches`, { batch_no: 'C-EXP', expiry_date: plus(-3), purchase_price: 9, selling_price: 18, quantity: 7 });
  assert.equal(b3.status, 201);
  const dup = await call('pharm', 'POST', `/api/medicines/${medId}/batches`, { batch_no: 'B1', expiry_date: plus(200), purchase_price: 11, selling_price: 22, quantity: 1 });
  assert.equal(dup.status, 409);
  const detail = await call('admin', 'GET', `/api/medicines/${medId}`);
  assert.equal(detail.data.medicine.available, 15, 'expired batch is not counted as available');
  assert.equal(detail.data.medicine.expired_qty, 7);
  const byName = Object.fromEntries(detail.data.batches.map((b) => [b.batch_no, b.id]));
  batchA = byName.A1; batchB = byName.B1; batchC = byName['C-EXP'];
});

test('billing uses FEFO and never sells expired stock', async () => {
  const quote = await call('pharm', 'POST', '/api/sales/quote', { items: [{ medicine_id: medId, quantity: 8 }] });
  assert.equal(quote.status, 200);
  const alloc = quote.data.lines.map((l) => [l.batch_no, l.quantity]);
  assert.deepEqual(alloc, [['A1', 5], ['B1', 3]], 'earliest-expiring eligible batch first, expired batch skipped');
  // MRP inclusive of 12% GST: 5*20 + 3*22 = 166
  assert.equal(quote.data.totals.subtotal, 166);
  assert.equal(quote.data.totals.grand_total, 166);
  assert.ok(Math.abs(quote.data.totals.tax_total - (166 - 166 / 1.12)) < 0.05);

  const tooMany = await call('pharm', 'POST', '/api/sales', { items: [{ medicine_id: medId, quantity: 16 }], payment_method: 'cash' });
  assert.equal(tooMany.status, 409);
  assert.match(tooMany.data.error, /Only 15/);

  const disc = await call('pharm', 'POST', '/api/sales', { items: [{ medicine_id: medId, quantity: 1, discount_percent: 50 }], payment_method: 'cash' });
  assert.equal(disc.status, 409, 'discount above permitted limit is rejected');

  const sale = await call('pharm', 'POST', '/api/sales', { items: [{ medicine_id: medId, quantity: 8 }], payment_method: 'upi', customer_name: 'Test Patient' });
  assert.equal(sale.status, 201, JSON.stringify(sale.data));
  saleId = sale.data.id;
  assert.match(sale.data.invoice_no, /^INV\/\d{4}-\d{2}\/\d{5}$/);

  const detail = await call('admin', 'GET', `/api/medicines/${medId}`);
  const qty = Object.fromEntries(detail.data.batches.map((b) => [b.batch_no, b.quantity]));
  assert.deepEqual(qty, { A1: 0, B1: 7, 'C-EXP': 7 });

  const pdf = await call('pharm', 'GET', `/api/sales/${saleId}/pdf`, undefined, { raw: true });
  assert.equal(pdf.status, 200);
  assert.equal((await pdf.arrayBuffer()).byteLength > 1000, true);
});

test('scheduled drugs require prescriber details', async () => {
  const m = await call('admin', 'POST', '/api/medicines', {
    name: 'Rx-only Test', category: 'Test', gst_rate: 12, purchase_price: 5, selling_price: 10, min_stock: 1, schedule: 'H1',
    initial_batch: { batch_no: 'RX1', expiry_date: plus(300), purchase_price: 5, selling_price: 10, quantity: 10 },
  });
  const noRx = await call('pharm', 'POST', '/api/sales', { items: [{ medicine_id: m.data.id, quantity: 1 }], payment_method: 'cash' });
  assert.equal(noRx.status, 422);
  const ok = await call('pharm', 'POST', '/api/sales', { items: [{ medicine_id: m.data.id, quantity: 1 }], payment_method: 'cash', customer_name: 'P', doctor_name: 'Dr Q' });
  assert.equal(ok.status, 201);
});

test('stock can never go negative', async () => {
  const r = await call('pharm', 'POST', '/api/stock/adjust', { batch_id: batchB, direction: 'out', quantity: 100, reason: 'test' });
  assert.equal(r.status, 409);
  const ok = await call('pharm', 'POST', '/api/stock/adjust', { batch_id: batchB, direction: 'in', quantity: 3, reason: 'Found in back store' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.after, 10);
  const staff = await call('staff', 'POST', '/api/stock/adjust', { batch_id: batchB, direction: 'in', quantity: 1, reason: 'x' });
  assert.equal(staff.status, 403);
});

test('expiry write-offs', async () => {
  const notExpired = await call('pharm', 'POST', '/api/expiry/writeoff', { batch_id: batchB, quantity: 1, kind: 'expired' });
  assert.equal(notExpired.status, 400);
  const w = await call('pharm', 'POST', '/api/expiry/writeoff', { batch_id: batchC, quantity: 7, kind: 'expired', note: 'Sent for destruction' });
  assert.equal(w.status, 200);
  assert.equal(w.data.after, 0);
  const sum = await call('pharm', 'GET', '/api/expiry/summary');
  assert.equal(sum.status, 200);
  assert.deepEqual(sum.data.windows, [30, 60, 90]);
  const within30 = await call('pharm', 'GET', '/api/expiry/batches?bucket=30');
  assert.ok(Array.isArray(within30.data));
});

test('purchases add stock only after verification', async () => {
  const body = {
    supplier_id: supplierId, supplier_invoice_no: 'T-001', invoice_date: plus(0),
    items: [
      { medicine_id: medId, batch_no: 'P1', expiry_date: plus(400), quantity: 20, free_quantity: 2, purchase_price: 10, selling_price: 21, gst_rate: 12 },
      { medicine_id: medId, batch_no: 'B1', expiry_date: plus(200), quantity: 5, purchase_price: 11, selling_price: 22, gst_rate: 12 },
    ],
  };
  const p = await call('admin', 'POST', '/api/purchases', body);
  assert.equal(p.status, 201, JSON.stringify(p.data));
  assert.equal((await call('admin', 'POST', '/api/purchases', body)).status, 409, 'duplicate supplier invoice blocked');
  let det = await call('admin', 'GET', `/api/medicines/${medId}`);
  assert.equal(det.data.medicine.available, 10, 'pending purchase does not change stock');
  assert.equal((await call('pharm', 'POST', `/api/purchases/${p.data.id}/verify`)).status, 403);
  const v = await call('admin', 'POST', `/api/purchases/${p.data.id}/verify`);
  assert.equal(v.status, 200);
  assert.equal(v.data.units, 27);
  det = await call('admin', 'GET', `/api/medicines/${medId}`);
  assert.equal(det.data.medicine.available, 37);
  assert.equal((await call('admin', 'POST', `/api/purchases/${p.data.id}/verify`)).status, 409, 'cannot verify twice');

  const mismatch = await call('admin', 'POST', '/api/purchases', { ...body, supplier_invoice_no: 'T-002', items: [{ ...body.items[1], expiry_date: plus(250) }] });
  const v2 = await call('admin', 'POST', `/api/purchases/${mismatch.data.id}/verify`);
  assert.equal(v2.status, 409, 'existing batch with different expiry is rejected');
});

test('cancelling a sale restores stock to the original batches', async () => {
  const before = (await call('admin', 'GET', `/api/medicines/${medId}`)).data.batches.find((b) => b.batch_no === 'A1').quantity;
  assert.equal((await call('pharm', 'POST', `/api/sales/${saleId}/cancel`, { reason: 'test' })).status, 403);
  const c = await call('admin', 'POST', `/api/sales/${saleId}/cancel`, { reason: 'Customer returned' });
  assert.equal(c.status, 200);
  const after = (await call('admin', 'GET', `/api/medicines/${medId}`)).data.batches.find((b) => b.batch_no === 'A1').quantity;
  assert.equal(after - before, 5);
  assert.equal((await call('admin', 'POST', `/api/sales/${saleId}/cancel`, { reason: 'again' })).status, 409);
});

test('reports, exports, notifications, search, audit', async () => {
  const list = await call('admin', 'GET', '/api/reports');
  assert.ok(list.data.length >= 10);
  for (const r of list.data) {
    const j = await call('admin', 'GET', `/api/reports/${r.key}?from=${plus(-120)}&to=${plus(0)}`);
    assert.equal(j.status, 200, `${r.key}: ${JSON.stringify(j.data)}`);
    assert.ok(Array.isArray(j.data.rows));
  }
  const pdf = await call('admin', 'GET', '/api/reports/sales-daily?format=pdf', undefined, { raw: true });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  const xlsx = await call('admin', 'GET', '/api/reports/stock?format=xlsx', undefined, { raw: true });
  assert.equal(xlsx.status, 200);
  assert.ok((await xlsx.arrayBuffer()).byteLength > 3000);

  const { syncAlerts } = await import('../server/lib/stock.js');
  await syncAlerts();
  const n = await call('staff', 'GET', '/api/notifications');
  assert.ok(n.data.rows.some((x) => x.type === 'expired' || x.type === 'out_of_stock' || x.type === 'low_stock'));

  const s = await call('staff', 'GET', '/api/search?q=Testamol');
  assert.equal(s.data.medicines[0].name, 'Testamol 500');
  assert.deepEqual(s.data.suppliers, [], 'staff cannot search suppliers by default');
  const s2 = await call('admin', 'GET', '/api/search?q=P1');
  assert.ok(s2.data.batches.some((b) => b.batch_no === 'P1'));

  const a = await call('admin', 'GET', '/api/audit?q=stock_adjust');
  assert.ok(a.data.rows.length >= 1);
});

test('settings update while registered-account permissions stay limited', async () => {
  const upd = await call('admin', 'PUT', '/api/settings/permissions', { staff: ['sales.create'] });
  assert.equal(upd.status, 400, 'role permissions are no longer configurable');
  assert.equal((await call('staff', 'POST', '/api/sales/quote', { items: [{ medicine_id: medId, quantity: 1 }] })).status, 403);
  const exp = await call('admin', 'PUT', '/api/settings/expiry', { windows: [15, 45, 90], notify_within_days: 45 });
  assert.deepEqual(exp.data.windows, [15, 45, 90]);
  assert.deepEqual((await call('pharm', 'GET', '/api/expiry/summary')).data.windows, [15, 45, 90]);
});

test('single-owner deployments do not expose user-management endpoints', async () => {
  assert.equal((await call('admin', 'GET', '/api/users')).status, 404);
  assert.equal((await call('admin', 'POST', '/api/users', { username: 'secondowner', password: 'Welcome123' })).status, 404);
});

test('backup and restore round-trip', async () => {
  const res = await call('admin', 'GET', '/api/backup/download', undefined, { raw: true });
  const payload = JSON.parse(await res.text());
  assert.ok(payload.tables.medicines.length > 40);
  assert.equal(Object.hasOwn(payload.tables, 'users'), false, 'backups never contain account credentials');
  const ownerHash = (await db.one("SELECT password_hash FROM users WHERE username = 'admin'")).password_hash;
  payload.tables.users = [{ id: 999, email: 'old@legacy.test', password_hash: 'old-hash' }];
  payload.tables.sales[0].user_id = 999;
  const json = JSON.stringify(payload);
  const before = (await call('admin', 'GET', `/api/medicines/${medId}`)).data.medicine.available;
  await call('admin', 'POST', '/api/stock/adjust', { batch_id: batchB, direction: 'in', quantity: 50, reason: 'to be rolled back' });
  const fd = new FormData();
  fd.append('file', new Blob([json], { type: 'application/json' }), 'b.json');
  fd.append('confirm', 'RESTORE');
  const rr = await call('admin', 'POST', '/api/backup/restore', fd);
  assert.equal(rr.status, 200, JSON.stringify(rr.data));
  assert.equal((await db.one("SELECT password_hash FROM users WHERE username = 'admin'")).password_hash, ownerHash);
  assert.equal((await db.one('SELECT user_id FROM sales WHERE id = $1', [payload.tables.sales[0].id])).user_id, null);
  const after = (await call('admin', 'GET', `/api/medicines/${medId}`)).data.medicine.available;
  assert.equal(after, before);
  // sequences continue after restore
  const m = await call('admin', 'POST', '/api/suppliers', { name: 'After restore' });
  assert.equal(m.status, 201);
});
