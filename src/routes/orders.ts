import { Router } from 'express';
import { pool } from '../db.ts';
import { runSeed } from '../seed.ts';

export const ordersRouter = Router();

ordersRouter.post('/seed', async (_req, res) => {
  try {
    const result = await runSeed();
    res.status(200).json({ ok: true, ...result });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Seed failed' });
  }
});

ordersRouter.get('/overview', async (req, res) => {
  const tenantId = typeof req.query.tenantId === 'string' && req.query.tenantId.trim() ? req.query.tenantId.trim() : null;

  try {
    const accountsRes = tenantId
      ? await pool.query(
          'SELECT id, tenant_id, name, initial_balance, balance, updated_at FROM accounts WHERE tenant_id = $1 ORDER BY id ASC',
          [tenantId]
        )
      : await pool.query(
          'SELECT id, tenant_id, name, initial_balance, balance, updated_at FROM accounts ORDER BY id ASC'
        );

    const itemsRes = tenantId
      ? await pool.query(
          'SELECT id, tenant_id, sku, name, available_qty, unit_price, updated_at FROM inventory_items WHERE tenant_id = $1 ORDER BY id ASC',
          [tenantId]
        )
      : await pool.query(
          'SELECT id, tenant_id, sku, name, available_qty, unit_price, updated_at FROM inventory_items ORDER BY id ASC'
        );

    res.json({
      accounts: accountsRes.rows,
      inventory_items: itemsRes.rows,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load overview' });
  }
});

ordersRouter.post('/reservations', async (req, res) => {
  const body = req.body ?? {};
  const tenantId = typeof body.tenantId === 'string' ? body.tenantId.trim() : '';
  const accountId = Number(body.accountId);
  const itemId = Number(body.itemId);
  const quantity = Number(body.quantity);

  if (!tenantId || !Number.isInteger(accountId) || accountId <= 0 || !Number.isInteger(itemId) || itemId <= 0 || !Number.isInteger(quantity) || quantity <= 0) {
    return res.status(400).json({
      error: 'Invalid request payload. Required: tenantId (string), accountId (positive integer), itemId (positive integer), quantity (positive integer).',
    });
  }

  try {
    const accountRes = await pool.query(
      'SELECT id, tenant_id, name, balance FROM accounts WHERE id = $1 AND tenant_id = $2',
      [accountId, tenantId]
    );
    if (accountRes.rows.length === 0) {
      return res.status(404).json({ error: 'Account not found for tenant' });
    }

    const itemRes = await pool.query(
      'SELECT id, tenant_id, sku, name, available_qty, unit_price FROM inventory_items WHERE id = $1 AND tenant_id = $2',
      [itemId, tenantId]
    );
    if (itemRes.rows.length === 0) {
      return res.status(404).json({ error: 'Inventory item not found for tenant' });
    }

    const account = accountRes.rows[0];
    const item = itemRes.rows[0];
    const unitPrice = Number(item.unit_price);
    const totalAmount = Number((unitPrice * quantity).toFixed(2));
    const currentBalance = Number(account.balance);

    if (Number(item.available_qty) < quantity) {
      return res.status(409).json({
        error: 'Insufficient inventory quantity',
        available_qty: Number(item.available_qty),
        requested_qty: quantity,
      });
    }

    if (currentBalance < totalAmount) {
      return res.status(409).json({
        error: 'Insufficient account balance',
        balance: currentBalance,
        required_amount: totalAmount,
      });
    }

    await pool.query(
      'UPDATE inventory_items SET available_qty = available_qty - $1, updated_at = NOW() WHERE id = $2',
      [quantity, itemId]
    );

    await pool.query(
      'UPDATE accounts SET balance = balance - $1, updated_at = NOW() WHERE id = $2',
      [totalAmount, accountId]
    );

    const reservationRes = await pool.query(
      `INSERT INTO reservations (tenant_id, account_id, item_id, quantity, total_amount, status)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, tenant_id, account_id, item_id, quantity, total_amount, status, created_at`,
      [tenantId, accountId, itemId, quantity, totalAmount, 'confirmed']
    );

    res.status(201).json({
      reservation: reservationRes.rows[0],
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to create reservation' });
  }
});

ordersRouter.get('/reservations', async (req, res) => {
  const tenantId = typeof req.query.tenantId === 'string' && req.query.tenantId.trim() ? req.query.tenantId.trim() : null;
  const rawLimit = Number(req.query.limit ?? 25);
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 && rawLimit <= 200 ? rawLimit : 25;

  try {
    const queryText = tenantId
      ? `SELECT
           r.id,
           r.tenant_id,
           r.account_id,
           a.name AS account_name,
           a.balance AS account_balance,
           r.item_id,
           i.sku AS item_sku,
           i.name AS item_name,
           i.unit_price,
           r.quantity,
           r.total_amount,
           r.status,
           r.created_at
         FROM reservations r
         JOIN accounts a ON a.id = r.account_id
         JOIN inventory_items i ON i.id = r.item_id
         WHERE r.tenant_id = $1
         ORDER BY r.created_at DESC, r.id DESC
         LIMIT $2`
      : `SELECT
           r.id,
           r.tenant_id,
           r.account_id,
           a.name AS account_name,
           a.balance AS account_balance,
           r.item_id,
           i.sku AS item_sku,
           i.name AS item_name,
           i.unit_price,
           r.quantity,
           r.total_amount,
           r.status,
           r.created_at
         FROM reservations r
         JOIN accounts a ON a.id = r.account_id
         JOIN inventory_items i ON i.id = r.item_id
         ORDER BY r.created_at DESC, r.id DESC
         LIMIT $1`;

    const params = tenantId ? [tenantId, limit] : [limit];
    const result = await pool.query(queryText, params);

    res.json({
      count: result.rows.length,
      reservations: result.rows,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to list reservations' });
  }
});

ordersRouter.post('/reconcile', async (req, res) => {
  const body = req.body ?? {};
  const tenantId = typeof body.tenantId === 'string' && body.tenantId.trim() ? body.tenantId.trim() : null;

  try {
    const accountsRes = tenantId
      ? await pool.query(
          'SELECT id, tenant_id, name, initial_balance, balance FROM accounts WHERE tenant_id = $1 ORDER BY id ASC',
          [tenantId]
        )
      : await pool.query(
          'SELECT id, tenant_id, name, initial_balance, balance FROM accounts ORDER BY id ASC'
        );

    const updatedAccounts = [];

    for (const account of accountsRes.rows) {
      const sumRes = await pool.query(
        `SELECT COALESCE(SUM(total_amount), 0) AS total_reserved
         FROM reservations
         WHERE account_id = $1 AND status = $2`,
        [account.id, 'confirmed']
      );

      const totalReserved = Number(sumRes.rows[0]?.total_reserved ?? 0);
      const nextBalance = Number((Number(account.initial_balance) - totalReserved).toFixed(2));

      const updateRes = await pool.query(
        'UPDATE accounts SET balance = $1, updated_at = NOW() WHERE id = $2 RETURNING id, tenant_id, name, initial_balance, balance, updated_at',
        [nextBalance, account.id]
      );

      if (updateRes.rows[0]) {
        updatedAccounts.push({
          ...updateRes.rows[0],
          previous_balance: account.balance,
          total_reserved: totalReserved.toFixed(2),
        });
      }
    }

    res.json({
      reconciled_count: updatedAccounts.length,
      accounts: updatedAccounts,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Batch reconciliation failed' });
  }
});
