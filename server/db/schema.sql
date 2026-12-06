-- MediShop IMS — PostgreSQL schema (v1)
-- Every money column is NUMERIC(12,2); quantities are whole units (strips/bottles/etc.).

CREATE TABLE IF NOT EXISTS app_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id             SERIAL PRIMARY KEY,
  name           TEXT NOT NULL,
  username       TEXT NOT NULL,
  email          TEXT,
  password_hash  TEXT NOT NULL,
  role           TEXT NOT NULL CHECK (role IN ('admin','pharmacist','staff')),
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  last_login_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS username TEXT;
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS registration_pending BOOLEAN NOT NULL DEFAULT FALSE;
CREATE UNIQUE INDEX IF NOT EXISTS users_email_uq ON users (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS users_username_uq ON users (lower(username));

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS counters (
  name  TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS suppliers (
  id               SERIAL PRIMARY KEY,
  code             TEXT NOT NULL UNIQUE,
  name             TEXT NOT NULL,
  contact_person   TEXT,
  phone            TEXT,
  email            TEXT,
  address          TEXT,
  gstin            TEXT,
  drug_license_no  TEXT,
  products_supplied TEXT,
  notes            TEXT,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS medicines (
  id               SERIAL PRIMARY KEY,
  code             TEXT NOT NULL UNIQUE,
  name             TEXT NOT NULL,
  generic_name     TEXT,
  brand_name       TEXT,
  category         TEXT NOT NULL,
  manufacturer     TEXT,
  dosage_form      TEXT,
  strength         TEXT,
  pack_size        TEXT,
  schedule         TEXT NOT NULL DEFAULT 'OTC' CHECK (schedule IN ('OTC','G','H','H1','X')),
  hsn_code         TEXT,
  gst_rate         NUMERIC(5,2) NOT NULL DEFAULT 12 CHECK (gst_rate >= 0 AND gst_rate <= 28),
  purchase_price   NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
  selling_price    NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
  min_stock        INTEGER NOT NULL DEFAULT 10 CHECK (min_stock >= 0),
  supplier_id      INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  barcode          TEXT,
  storage_location TEXT,
  description      TEXT,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS medicines_barcode_uq ON medicines (barcode) WHERE barcode IS NOT NULL AND barcode <> '';
CREATE INDEX IF NOT EXISTS medicines_name_idx ON medicines (lower(name));
CREATE INDEX IF NOT EXISTS medicines_category_idx ON medicines (category);

-- Each medicine can have many batches; each batch carries its own quantity and expiry.
CREATE TABLE IF NOT EXISTS batches (
  id             SERIAL PRIMARY KEY,
  medicine_id    INTEGER NOT NULL REFERENCES medicines(id) ON DELETE RESTRICT,
  batch_no       TEXT NOT NULL,
  mfg_date       DATE,
  expiry_date    DATE NOT NULL,
  purchase_price NUMERIC(12,2) NOT NULL CHECK (purchase_price >= 0),
  selling_price  NUMERIC(12,2) NOT NULL CHECK (selling_price >= 0),
  quantity       INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),  -- never negative
  supplier_id    INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (medicine_id, batch_no),
  CHECK (mfg_date IS NULL OR mfg_date < expiry_date)
);
CREATE INDEX IF NOT EXISTS batches_expiry_idx ON batches (expiry_date);
CREATE INDEX IF NOT EXISTS batches_medicine_idx ON batches (medicine_id);

CREATE TABLE IF NOT EXISTS purchases (
  id                  SERIAL PRIMARY KEY,
  purchase_no         TEXT NOT NULL UNIQUE,
  supplier_id         INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  supplier_invoice_no TEXT NOT NULL,
  invoice_date        DATE NOT NULL,
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed','cancelled')),
  subtotal            NUMERIC(12,2) NOT NULL DEFAULT 0,
  tax_total           NUMERIC(12,2) NOT NULL DEFAULT 0,
  total               NUMERIC(12,2) NOT NULL DEFAULT 0,
  notes               TEXT,
  created_by          INTEGER REFERENCES users(id) ON DELETE SET NULL,
  verified_by         INTEGER REFERENCES users(id) ON DELETE SET NULL,
  verified_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (supplier_id, supplier_invoice_no)
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id             SERIAL PRIMARY KEY,
  purchase_id    INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  medicine_id    INTEGER NOT NULL REFERENCES medicines(id) ON DELETE RESTRICT,
  batch_no       TEXT NOT NULL,
  mfg_date       DATE,
  expiry_date    DATE NOT NULL,
  quantity       INTEGER NOT NULL CHECK (quantity > 0),
  free_quantity  INTEGER NOT NULL DEFAULT 0 CHECK (free_quantity >= 0),
  purchase_price NUMERIC(12,2) NOT NULL CHECK (purchase_price >= 0),
  selling_price  NUMERIC(12,2) NOT NULL CHECK (selling_price >= 0),
  gst_rate       NUMERIC(5,2) NOT NULL DEFAULT 12,
  line_total     NUMERIC(12,2) NOT NULL DEFAULT 0,
  batch_id       INTEGER REFERENCES batches(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS sales (
  id               SERIAL PRIMARY KEY,
  invoice_no       TEXT NOT NULL UNIQUE,
  customer_name    TEXT,
  customer_phone   TEXT,
  doctor_name      TEXT,
  prescription_ref TEXT,
  subtotal         NUMERIC(12,2) NOT NULL,
  discount_total   NUMERIC(12,2) NOT NULL DEFAULT 0,
  taxable_total    NUMERIC(12,2) NOT NULL,
  cgst_total       NUMERIC(12,2) NOT NULL DEFAULT 0,
  sgst_total       NUMERIC(12,2) NOT NULL DEFAULT 0,
  igst_total       NUMERIC(12,2) NOT NULL DEFAULT 0,
  tax_total        NUMERIC(12,2) NOT NULL DEFAULT 0,
  round_off        NUMERIC(12,2) NOT NULL DEFAULT 0,
  grand_total      NUMERIC(12,2) NOT NULL,
  payment_method   TEXT NOT NULL CHECK (payment_method IN ('cash','upi','card')),
  prices_include_gst BOOLEAN NOT NULL DEFAULT TRUE,
  status           TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','cancelled')),
  cancel_reason    TEXT,
  notes            TEXT,
  user_id          INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sales_created_idx ON sales (created_at);

CREATE TABLE IF NOT EXISTS sale_items (
  id               SERIAL PRIMARY KEY,
  sale_id          INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  medicine_id      INTEGER NOT NULL REFERENCES medicines(id) ON DELETE RESTRICT,
  batch_id         INTEGER NOT NULL REFERENCES batches(id) ON DELETE RESTRICT,
  medicine_name    TEXT NOT NULL,
  batch_no         TEXT NOT NULL,
  expiry_date      DATE NOT NULL,
  hsn_code         TEXT,
  schedule         TEXT,
  quantity         INTEGER NOT NULL CHECK (quantity > 0),
  unit_price       NUMERIC(12,2) NOT NULL,
  unit_cost        NUMERIC(12,2) NOT NULL,
  discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  discount_amount  NUMERIC(12,2) NOT NULL DEFAULT 0,
  gst_rate         NUMERIC(5,2) NOT NULL,
  taxable_value    NUMERIC(12,2) NOT NULL,
  tax_amount       NUMERIC(12,2) NOT NULL,
  line_total       NUMERIC(12,2) NOT NULL
);
CREATE INDEX IF NOT EXISTS sale_items_sale_idx ON sale_items (sale_id);

-- Every change to batch quantity is recorded here (stock ledger).
CREATE TABLE IF NOT EXISTS stock_movements (
  id             BIGSERIAL PRIMARY KEY,
  medicine_id    INTEGER NOT NULL REFERENCES medicines(id) ON DELETE RESTRICT,
  batch_id       INTEGER NOT NULL REFERENCES batches(id) ON DELETE RESTRICT,
  type           TEXT NOT NULL CHECK (type IN ('opening','purchase','sale','sale_return','adjustment_in','adjustment_out','expired','damaged')),
  quantity       INTEGER NOT NULL,          -- signed: + adds stock, - removes stock
  balance_after  INTEGER NOT NULL CHECK (balance_after >= 0),
  unit_cost      NUMERIC(12,2),
  reference_type TEXT,
  reference_id   INTEGER,
  reason         TEXT,
  user_id        INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_movements_created_idx ON stock_movements (created_at);
CREATE INDEX IF NOT EXISTS stock_movements_medicine_idx ON stock_movements (medicine_id);

CREATE TABLE IF NOT EXISTS notifications (
  id          SERIAL PRIMARY KEY,
  alert_key   TEXT,                 -- set for auto-generated alerts so they can be de-duplicated and auto-resolved
  type        TEXT NOT NULL,        -- low_stock | out_of_stock | expiring | expired | purchase | inventory
  severity    TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info','warning','critical')),
  title       TEXT NOT NULL,
  message     TEXT NOT NULL,
  link        TEXT,
  is_read     BOOLEAN NOT NULL DEFAULT FALSE,
  resolved_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS notifications_open_key_uq ON notifications (alert_key) WHERE resolved_at IS NULL AND alert_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS audit_logs (
  id         BIGSERIAL PRIMARY KEY,
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_name  TEXT,
  action     TEXT NOT NULL,
  entity     TEXT NOT NULL,
  entity_id  TEXT,
  details    JSONB,
  ip         TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (created_at);
