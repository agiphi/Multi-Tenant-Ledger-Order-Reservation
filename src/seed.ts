import fs from 'fs';
import path from 'path';
import { pool } from './db.ts';

export async function runSeed() {
  const schemaPath = path.resolve(process.cwd(), 'sql', 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  await pool.query(schemaSql);

  const accountsRes = await pool.query(
    'SELECT id, tenant_id, name, initial_balance, balance FROM accounts ORDER BY id'
  );
  const itemsRes = await pool.query(
    'SELECT id, tenant_id, sku, name, available_qty, unit_price FROM inventory_items ORDER BY id'
  );
  const reservationsRes = await pool.query(
    'SELECT COUNT(*)::int AS count FROM reservations'
  );

  return {
    accounts: accountsRes.rows,
    inventory_items: itemsRes.rows,
    reservations_count: reservationsRes.rows[0]?.count ?? 0,
  };
}
