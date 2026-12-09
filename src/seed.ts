import fs from 'fs';
import path from 'path';
import { pool } from './db.ts';

export async function runSeed() {
  const schemaPath = path.resolve(process.cwd(), 'sql', 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  await pool.query(schemaSql);

  await pool.query('TRUNCATE TABLE reservations, inventory_items, accounts RESTART IDENTITY CASCADE');

  await pool.query(
    `INSERT INTO accounts (tenant_id, name, initial_balance, balance) VALUES
      ($1, $2, $3, $4),
      ($5, $6, $7, $8),
      ($9, $10, $11, $12),
      ($13, $14, $15, $16)`,
    [
      'tenant-alpha', 'Alpha Operating Ledger', 50000.0, 49650.0,
      'tenant-alpha', 'Alpha Fulfillment Reserve', 25000.0, 25000.0,
      'tenant-beta', 'Beta Wholesale Account', 40000.0, 39760.0,
      'tenant-beta', 'Beta Regional Treasury', 15000.0, 15000.0,
    ]
  );

  await pool.query(
    `INSERT INTO inventory_items (tenant_id, sku, name, available_qty, unit_price) VALUES
      ($1, $2, $3, $4, $5),
      ($6, $7, $8, $9, $10),
      ($11, $12, $13, $14, $15),
      ($16, $17, $18, $19, $20)`,
    [
      'tenant-alpha', 'SKU-1001', 'Industrial Valve Assembly', 5000, 175.0,
      'tenant-alpha', 'SKU-1002', 'Precision Flow Sensor', 5000, 95.0,
      'tenant-beta', 'SKU-2001', 'Modular Relay Controller', 5000, 120.0,
      'tenant-beta', 'SKU-2002', 'Thermal Manifold Unit', 5000, 210.0,
    ]
  );

  await pool.query(
    `INSERT INTO reservations (tenant_id, account_id, item_id, quantity, total_amount, status) VALUES
      ($1, $2, $3, $4, $5, $6),
      ($7, $8, $9, $10, $11, $12)`,
    [
      'tenant-alpha', 1, 1, 2, 350.0, 'confirmed',
      'tenant-beta', 3, 3, 2, 240.0, 'confirmed',
    ]
  );

  const accountsRes = await pool.query('SELECT id, tenant_id, name, initial_balance, balance FROM accounts ORDER BY id');
  const itemsRes = await pool.query('SELECT id, tenant_id, sku, name, available_qty, unit_price FROM inventory_items ORDER BY id');
  const reservationsRes = await pool.query('SELECT COUNT(*)::int AS count FROM reservations');

  return {
    accounts: accountsRes.rows,
    inventory_items: itemsRes.rows,
    reservations_count: reservationsRes.rows[0]?.count ?? 0,
  };
}
