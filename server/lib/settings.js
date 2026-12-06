// Shop settings, stored as JSON values in the settings table and cached in memory.
import { db } from '../db/index.js';

export const PERMISSIONS = {
  'inventory.view': 'View medicine inventory',
  'inventory.manage': 'Add / edit / deactivate medicines',
  'stock.view': 'View stock levels and history',
  'stock.adjust': 'Adjust stock and add opening batches',
  'expiry.view': 'View expiry information',
  'expiry.writeoff': 'Record expired / damaged stock',
  'sales.view': 'View sales records and invoices',
  'sales.create': 'Create sales (billing)',
  'sales.cancel': 'Cancel sales and restore stock',
  'purchases.view': 'View purchases',
  'purchases.manage': 'Create and edit purchases',
  'purchases.verify': 'Verify purchases (adds stock)',
  'suppliers.view': 'View suppliers',
  'suppliers.manage': 'Add / edit suppliers',
  'reports.view': 'View stock, low-stock and expiry reports',
  'reports.financial': 'View sales, profit, GST and purchase reports',
  'users.manage': 'Manage users',
  'settings.manage': 'Change shop settings',
  'audit.view': 'View audit log',
  'backup.manage': 'Backup and restore data',
};

const ROLE_DEFAULTS = {
  pharmacist: [
    'inventory.view', 'stock.view', 'stock.adjust', 'expiry.view', 'expiry.writeoff',
    'sales.view', 'sales.create', 'purchases.view', 'suppliers.view', 'reports.view',
  ],
  staff: ['inventory.view', 'stock.view', 'expiry.view'],
};

export const ROLE_LOCKED = {
  admin: Object.keys(PERMISSIONS),
  staff: ROLE_DEFAULTS.staff,
};

export const DEFAULT_SETTINGS = {
  shop: {
    name: 'My Medical Store',
    address: '',
    city: '',
    state: 'Maharashtra',
    state_code: '27',
    pincode: '',
    phone: '',
    email: '',
    gstin: '',
    drug_license_no: '',
  },
  invoice: {
    prefix: 'INV',
    footer: 'Thank you! Get well soon.',
    terms: 'Goods once sold will not be taken back or exchanged without the bill. Please check expiry before use.',
    show_pharmacist: true,
  },
  tax: {
    prices_include_gst: true, // MRP in India is tax-inclusive
    default_gst_rate: 12,
    supply_type: 'intra', // intra-state → CGST + SGST, inter-state → IGST
  },
  sales: {
    max_discount_percent: 10,
    block_days_before_expiry: 0, // extra safety margin: refuse batches expiring within N days
    prescription_required_schedules: ['H', 'H1', 'X'],
  },
  alerts: {
    default_min_stock: 10,
  },
  expiry: {
    windows: [30, 60, 90],
    notify_within_days: 30,
  },
  backup: {
    auto_enabled: true,
    interval_hours: 24,
    retention: 14,
  },
};

let cache = null;

// Pass a transaction's query function when calling from inside a transaction
// (the embedded database serialises queries, so using the global handle there would wait forever).
export async function loadSettings(qfn) {
  const rows = qfn ? (await qfn('SELECT key, value FROM settings')).rows : await db.many('SELECT key, value FROM settings');
  const out = structuredClone(DEFAULT_SETTINGS);
  for (const r of rows) {
    if (r.key in out && typeof out[r.key] === 'object' && !Array.isArray(out[r.key])) {
      out[r.key] = { ...out[r.key], ...r.value };
    } else {
      out[r.key] = r.value;
    }
  }
  cache = out;
  return out;
}

export async function getSettings(qfn) {
  return cache || loadSettings(qfn);
}

export async function saveSetting(q, key, value, userId) {
  await q(
    `INSERT INTO settings (key, value, updated_at, updated_by) VALUES ($1, $2, now(), $3)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [key, JSON.stringify(value), userId ?? null]
  );
  cache = null;
}

export async function permissionsFor(role) {
  if (role in ROLE_LOCKED) return ROLE_LOCKED[role];
  const s = await getSettings();
  return (ROLE_DEFAULTS[role] || []).filter((p) => p in PERMISSIONS);
}
