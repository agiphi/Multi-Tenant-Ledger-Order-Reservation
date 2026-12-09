CREATE TABLE IF NOT EXISTS accounts (
  id SERIAL PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  initial_balance NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (initial_balance >= 0),
  balance NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, name)
);

CREATE TABLE IF NOT EXISTS inventory_items (
  id SERIAL PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  available_qty INTEGER NOT NULL DEFAULT 0 CHECK (available_qty >= 0),
  unit_price NUMERIC(14, 2) NOT NULL CHECK (unit_price >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, sku)
);

CREATE TABLE IF NOT EXISTS reservations (
  id SERIAL PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  total_amount NUMERIC(14, 2) NOT NULL CHECK (total_amount >= 0),
  status TEXT NOT NULL DEFAULT 'confirmed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_accounts_tenant_id
  ON accounts (tenant_id);

CREATE INDEX IF NOT EXISTS idx_inventory_items_tenant_sku
  ON inventory_items (tenant_id, sku);

CREATE INDEX IF NOT EXISTS idx_reservations_tenant_created
  ON reservations (tenant_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_reservations_account_status
  ON reservations (account_id, status);

INSERT INTO accounts (id, tenant_id, name, initial_balance, balance)
VALUES
  (1, 'tenant-alpha', 'Alpha Operating Ledger', 50000.00, 49650.00),
  (2, 'tenant-alpha', 'Alpha Fulfillment Reserve', 25000.00, 25000.00),
  (3, 'tenant-beta', 'Beta Wholesale Account', 40000.00, 39760.00),
  (4, 'tenant-beta', 'Beta Regional Treasury', 15000.00, 15000.00)
ON CONFLICT DO NOTHING;

INSERT INTO inventory_items (id, tenant_id, sku, name, available_qty, unit_price)
VALUES
  (1, 'tenant-alpha', 'SKU-1001', 'Industrial Valve Assembly', 5000, 175.00),
  (2, 'tenant-alpha', 'SKU-1002', 'Precision Flow Sensor', 5000, 95.00),
  (3, 'tenant-beta', 'SKU-2001', 'Modular Relay Controller', 5000, 120.00),
  (4, 'tenant-beta', 'SKU-2002', 'Thermal Manifold Unit', 5000, 210.00)
ON CONFLICT DO NOTHING;

INSERT INTO reservations (id, tenant_id, account_id, item_id, quantity, total_amount, status)
VALUES
  (1, 'tenant-alpha', 1, 1, 2, 350.00, 'confirmed'),
  (2, 'tenant-beta', 3, 3, 2, 240.00, 'confirmed')
ON CONFLICT DO NOTHING;

SELECT setval(
  pg_get_serial_sequence('accounts', 'id'),
  GREATEST(COALESCE((SELECT MAX(id) FROM accounts), 1), 1)
);

SELECT setval(
  pg_get_serial_sequence('inventory_items', 'id'),
  GREATEST(COALESCE((SELECT MAX(id) FROM inventory_items), 1), 1)
);

SELECT setval(
  pg_get_serial_sequence('reservations', 'id'),
  GREATEST(COALESCE((SELECT MAX(id) FROM reservations), 1), 1)
);
