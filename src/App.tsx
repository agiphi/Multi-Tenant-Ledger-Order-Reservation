import { useState, useEffect } from 'react';
import { Play, RefreshCw, Database, ArrowUpRight, Layers } from 'lucide-react';

interface ApiLogEntry {
  id: number;
  method: string;
  endpoint: string;
  status: number;
  ok: boolean;
  durationMs: number;
  timestamp: string;
  payload: unknown;
}

interface ReservationRow {
  id: number;
  tenant_id: string;
  account_id: number;
  account_name: string;
  account_balance: string;
  item_id: number;
  item_sku: string;
  item_name: string;
  unit_price: string;
  quantity: number;
  total_amount: string;
  status: string;
  created_at: string;
}

interface AccountRow {
  id: number;
  tenant_id: string;
  name: string;
  initial_balance: string;
  balance: string;
}

interface InventoryRow {
  id: number;
  tenant_id: string;
  sku: string;
  name: string;
  available_qty: number;
  unit_price: string;
}

export default function App() {
  const [tenantId, setTenantId] = useState('tenant-alpha');
  const [accountId, setAccountId] = useState('1');
  const [itemId, setItemId] = useState('1');
  const [quantity, setQuantity] = useState('2');

  const [filterTenant, setFilterTenant] = useState('');
  const [listLimit, setListLimit] = useState('25');
  const [reconcileTenant, setReconcileTenant] = useState('');

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [logs, setLogs] = useState<ApiLogEntry[]>([]);
  const [selectedLogId, setSelectedLogId] = useState<number | null>(null);

  const [reservations, setReservations] = useState<ReservationRow[]>([]);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [inventory, setInventory] = useState<InventoryRow[]>([]);
  const [dataError, setDataError] = useState<string | null>(null);

  const activeLog = logs.find((entry) => entry.id === selectedLogId) ?? logs[0] ?? null;

  async function executeRequest(
    actionKey: string,
    method: 'GET' | 'POST',
    endpoint: string,
    body?: Record<string, unknown>
  ) {
    setBusyAction(actionKey);
    const started = performance.now();
    try {
      const response = await fetch(endpoint, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const durationMs = Math.round(performance.now() - started);
      let parsed: unknown = null;
      const text = await response.text();
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = { raw: text };
      }

      const entry: ApiLogEntry = {
        id: Date.now() + Math.floor(Math.random() * 1000),
        method,
        endpoint,
        status: response.status,
        ok: response.ok,
        durationMs,
        timestamp: new Date().toLocaleTimeString(),
        payload: parsed,
      };

      setLogs((prev) => [entry, ...prev].slice(0, 8));
      setSelectedLogId(entry.id);

      if (!response.ok) {
        const msg =
          typeof parsed === 'object' && parsed !== null && 'error' in parsed
            ? String((parsed as { error: unknown }).error)
            : `HTTP ${response.status}`;
        setDataError(msg);
      } else {
        setDataError(null);
      }

      return { ok: response.ok, data: parsed };
    } catch (err: any) {
      const durationMs = Math.round(performance.now() - started);
      const message = err?.message || 'Network request failed';
      const entry: ApiLogEntry = {
        id: Date.now() + Math.floor(Math.random() * 1000),
        method,
        endpoint,
        status: 0,
        ok: false,
        durationMs,
        timestamp: new Date().toLocaleTimeString(),
        payload: { error: message },
      };
      setLogs((prev) => [entry, ...prev].slice(0, 8));
      setSelectedLogId(entry.id);
      setDataError(message);
      return { ok: false, data: null };
    } finally {
      setBusyAction(null);
    }
  }

  async function refreshOverview(silent = false) {
    const query = filterTenant ? `?tenantId=${encodeURIComponent(filterTenant)}` : '';
    const overviewEndpoint = `/api/orders/overview${query}`;
    if (silent) {
      try {
        const [ovRes, listRes] = await Promise.all([
          fetch(overviewEndpoint),
          fetch(`/api/orders/reservations?limit=${encodeURIComponent(listLimit)}${filterTenant ? `&tenantId=${encodeURIComponent(filterTenant)}` : ''}`),
        ]);
        if (ovRes.ok) {
          const ovData = await ovRes.json();
          setAccounts(ovData.accounts ?? []);
          setInventory(ovData.inventory_items ?? []);
          setDataError(null);
        } else {
          const errData = await ovRes.json().catch(() => null);
          setDataError(errData?.error || `HTTP ${ovRes.status}`);
        }
        if (listRes.ok) {
          const listData = await listRes.json();
          setReservations(listData.reservations ?? []);
        }
      } catch (err: any) {
        setDataError(err?.message || 'Failed to reach backend');
      }
      return;
    }

    const res = await executeRequest('overview', 'GET', overviewEndpoint);
    if (res.ok && res.data && typeof res.data === 'object') {
      const payload = res.data as { accounts?: AccountRow[]; inventory_items?: InventoryRow[] };
      setAccounts(payload.accounts ?? []);
      setInventory(payload.inventory_items ?? []);
    }
  }

  async function handleSeed() {
    const res = await executeRequest('seed', 'POST', '/api/orders/seed');
    if (res.ok) {
      await refreshOverview(true);
    }
  }

  async function handleCreateReservation(e: React.FormEvent) {
    e.preventDefault();
    const res = await executeRequest('create', 'POST', '/api/orders/reservations', {
      tenantId,
      accountId: Number(accountId),
      itemId: Number(itemId),
      quantity: Number(quantity),
    });
    if (res.ok) {
      await refreshOverview(true);
    }
  }

  async function handleListReservations() {
    const params = new URLSearchParams();
    if (filterTenant.trim()) params.set('tenantId', filterTenant.trim());
    if (listLimit.trim()) params.set('limit', listLimit.trim());
    const res = await executeRequest('list', 'GET', `/api/orders/reservations?${params.toString()}`);
    if (res.ok && res.data && typeof res.data === 'object') {
      const payload = res.data as { reservations?: ReservationRow[] };
      setReservations(payload.reservations ?? []);
    }
  }

  async function handleReconcile() {
    const body = reconcileTenant.trim() ? { tenantId: reconcileTenant.trim() } : {};
    const res = await executeRequest('reconcile', 'POST', '/api/orders/reconcile', body);
    if (res.ok) {
      await refreshOverview(true);
    }
  }

  useEffect(() => {
    refreshOverview(true);
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-8 px-6 py-4">
          <a href="#top" className="text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Ledger &amp; Reservation
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#requests" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Requests
            </a>
            <a href="#responses" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Responses
            </a>
            <a href="#reservations" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Reservations
            </a>
            <a href="#ledger" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Accounts &amp; Stock
            </a>
          </nav>

          <button
            type="button"
            onClick={handleSeed}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <Database className="h-4 w-4" />
            <span>{busyAction === 'seed' ? 'Seeding...' : 'Seed Sample Data'}</span>
          </button>
        </div>
      </header>

      <main id="top" className="mx-auto max-w-[1400px] px-6 py-8">
        <div className="mb-8 flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
              Multi-Tenant Order &amp; Ledger Service
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Trigger reservation, query, and batch reconciliation requests against the PostgreSQL backend.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500 font-mono tabular-nums">
            <span>Accounts: {accounts.length}</span>
            <span aria-hidden="true">·</span>
            <span>Items: {inventory.length}</span>
            <span aria-hidden="true">·</span>
            <span>Reservations: {reservations.length}</span>
          </div>
        </div>

        {dataError && (
          <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            <span className="font-semibold">Error: </span>
            <span className="font-mono">{dataError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
          <section id="requests" className="lg:col-span-5 space-y-6">
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">Create Reservation</h2>
                <span className="font-mono text-xs text-slate-500">POST /api/orders/reservations</span>
              </div>

              <form onSubmit={handleCreateReservation} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="tenantId" className="block text-xs font-medium text-slate-700 mb-1">
                      Tenant ID
                    </label>
                    <input
                      id="tenantId"
                      type="text"
                      value={tenantId}
                      onChange={(e) => setTenantId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="quantity" className="block text-xs font-medium text-slate-700 mb-1">
                      Quantity
                    </label>
                    <input
                      id="quantity"
                      type="number"
                      min={1}
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="accountId" className="block text-xs font-medium text-slate-700 mb-1">
                      Account ID
                    </label>
                    <input
                      id="accountId"
                      type="number"
                      min={1}
                      value={accountId}
                      onChange={(e) => setAccountId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="itemId" className="block text-xs font-medium text-slate-700 mb-1">
                      Item ID
                    </label>
                    <input
                      id="itemId"
                      type="number"
                      min={1}
                      value={itemId}
                      onChange={(e) => setItemId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                      required
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busyAction !== null}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <Play className="h-4 w-4" />
                  <span>{busyAction === 'create' ? 'Submitting...' : 'Submit Reservation'}</span>
                </button>
              </form>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">List Recent Reservations</h2>
                <span className="font-mono text-xs text-slate-500">GET /api/orders/reservations</span>
              </div>

              <div className="grid grid-cols-2 gap-4 mb-4">
                <div>
                  <label htmlFor="filterTenant" className="block text-xs font-medium text-slate-700 mb-1">
                    Tenant Filter (optional)
                  </label>
                  <input
                    id="filterTenant"
                    type="text"
                    placeholder="All tenants"
                    value={filterTenant}
                    onChange={(e) => setFilterTenant(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="listLimit" className="block text-xs font-medium text-slate-700 mb-1">
                    Limit
                  </label>
                  <input
                    id="listLimit"
                    type="number"
                    min={1}
                    max={200}
                    value={listLimit}
                    onChange={(e) => setListLimit(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleListReservations}
                  disabled={busyAction !== null}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>{busyAction === 'list' ? 'Fetching...' : 'Fetch Reservations'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => refreshOverview(false)}
                  disabled={busyAction !== null}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <Layers className="h-4 w-4" />
                  <span>Overview</span>
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">Batch Reconciliation</h2>
                <span className="font-mono text-xs text-slate-500">POST /api/orders/reconcile</span>
              </div>

              <div className="mb-4">
                <label htmlFor="reconcileTenant" className="block text-xs font-medium text-slate-700 mb-1">
                  Tenant Scope (optional)
                </label>
                <input
                  id="reconcileTenant"
                  type="text"
                  placeholder="All tenants"
                  value={reconcileTenant}
                  onChange={(e) => setReconcileTenant(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={handleReconcile}
                disabled={busyAction !== null}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <ArrowUpRight className="h-4 w-4" />
                <span>{busyAction === 'reconcile' ? 'Reconciling...' : 'Run Batch Reconciliation'}</span>
              </button>
            </div>
          </section>

          <section id="responses" className="lg:col-span-7 space-y-6">
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Response Inspector</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {activeLog
                      ? `${activeLog.method} ${activeLog.endpoint} · ${activeLog.timestamp}`
                      : 'Trigger any request on the left to inspect its response payload.'}
                  </p>
                </div>

                {activeLog && (
                  <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                    <span className={activeLog.ok ? 'font-semibold text-emerald-700' : 'font-semibold text-red-700'}>
                      {activeLog.ok ? `OK ${activeLog.status}` : `ERR ${activeLog.status || 'NET'}`}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      /
                    </span>
                    <span className="text-slate-600">{activeLog.durationMs} ms</span>
                  </div>
                )}
              </div>

              {logs.length > 1 && (
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  {logs.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => setSelectedLogId(entry.id)}
                      className={`rounded-md px-2.5 py-1 text-xs font-mono tabular-nums transition-colors whitespace-nowrap ${
                        activeLog?.id === entry.id
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {entry.method} {entry.endpoint.split('?')[0].replace('/api/orders', '')} · {entry.status || 'ERR'}
                    </button>
                  ))}
                </div>
              )}

              <pre className="max-h-80 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 text-xs leading-relaxed text-slate-100 font-mono">
                {activeLog ? JSON.stringify(activeLog.payload, null, 2) : 'No response captured yet.'}
              </pre>
            </div>

            <div id="reservations" className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
                <h2 className="text-base font-semibold text-slate-900">Recent Reservations</h2>
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  {reservations.length} rows
                </span>
              </div>

              {reservations.length === 0 ? (
                <div className="px-6 py-10 text-center">
                  <p className="text-sm text-slate-600">No reservations loaded yet.</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Click Seed Sample Data or Fetch Reservations to populate this table.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">ID</th>
                        <th className="px-4 py-2.5 font-medium">Tenant</th>
                        <th className="px-4 py-2.5 font-medium">Account</th>
                        <th className="px-4 py-2.5 font-medium">Item</th>
                        <th className="px-4 py-2.5 font-medium text-right">Qty</th>
                        <th className="px-4 py-2.5 font-medium text-right">Amount</th>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reservations.map((row) => (
                        <tr key={row.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5 font-mono tabular-nums text-slate-900">{row.id}</td>
                          <td className="px-4 py-2.5 font-mono text-slate-700">{row.tenant_id}</td>
                          <td className="px-4 py-2.5 text-slate-800">
                            {row.account_name} <span className="font-mono text-slate-500">#{row.account_id}</span>
                          </td>
                          <td className="px-4 py-2.5 text-slate-800">
                            {row.item_name} <span className="font-mono text-slate-500">{row.item_sku}</span>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">
                            {row.quantity}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">
                            ${Number(row.total_amount).toFixed(2)}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-700">{row.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </div>

        <section id="ledger" className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h2 className="text-base font-semibold text-slate-900">Accounts</h2>
              <span className="text-xs text-slate-500">Click row to populate reservation form</span>
            </div>
            {accounts.length === 0 ? (
              <div className="px-6 py-8 text-center text-sm text-slate-500">No account records loaded.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">ID</th>
                      <th className="px-4 py-2.5 font-medium">Tenant</th>
                      <th className="px-4 py-2.5 font-medium">Name</th>
                      <th className="px-4 py-2.5 font-medium text-right">Initial</th>
                      <th className="px-4 py-2.5 font-medium text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {accounts.map((acc) => (
                      <tr
                        key={acc.id}
                        onClick={() => {
                          setTenantId(acc.tenant_id);
                          setAccountId(String(acc.id));
                        }}
                        className="cursor-pointer hover:bg-blue-50/50 transition-colors"
                      >
                        <td className="px-4 py-2.5 font-mono tabular-nums text-slate-900">{acc.id}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-700">{acc.tenant_id}</td>
                        <td className="px-4 py-2.5 text-slate-900">{acc.name}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600">
                          ${Number(acc.initial_balance).toFixed(2)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">
                          ${Number(acc.balance).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h2 className="text-base font-semibold text-slate-900">Inventory Items</h2>
              <span className="text-xs text-slate-500">Click row to populate reservation form</span>
            </div>
            {inventory.length === 0 ? (
              <div className="px-6 py-8 text-center text-sm text-slate-500">No inventory records loaded.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">ID</th>
                      <th className="px-4 py-2.5 font-medium">Tenant</th>
                      <th className="px-4 py-2.5 font-medium">SKU</th>
                      <th className="px-4 py-2.5 font-medium">Name</th>
                      <th className="px-4 py-2.5 font-medium text-right">Qty</th>
                      <th className="px-4 py-2.5 font-medium text-right">Price</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {inventory.map((item) => (
                      <tr
                        key={item.id}
                        onClick={() => {
                          setTenantId(item.tenant_id);
                          setItemId(String(item.id));
                        }}
                        className="cursor-pointer hover:bg-blue-50/50 transition-colors"
                      >
                        <td className="px-4 py-2.5 font-mono tabular-nums text-slate-900">{item.id}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-700">{item.tenant_id}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-700">{item.sku}</td>
                        <td className="px-4 py-2.5 text-slate-900">{item.name}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">
                          {item.available_qty}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">
                          ${Number(item.unit_price).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
