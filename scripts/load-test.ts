interface CliConfig {
  baseUrl: string;
  concurrency: number;
  totalRequests: number;
  tenantId: string;
  accountId: number;
  itemId: number;
  quantity: number;
  reconcileEvery: number;
}

function parseArgValue(args: string[], flag: string): string | undefined {
  const eqPrefix = `${flag}=`;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === flag && i + 1 < args.length) {
      return args[i + 1];
    }
    if (args[i].startsWith(eqPrefix)) {
      return args[i].slice(eqPrefix.length);
    }
  }
  return undefined;
}

function findPositionalUrl(args: string[]): string | undefined {
  for (const arg of args) {
    if (arg.startsWith('http://') || arg.startsWith('https://')) {
      return arg;
    }
  }
  return undefined;
}

function toPositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function loadConfig(): CliConfig {
  const args = process.argv.slice(2);
  const defaultPort = process.env.PORT || '3000';
  const rawUrl =
    parseArgValue(args, '--url') ??
    findPositionalUrl(args) ??
    process.env.TARGET_URL ??
    process.env.BASE_URL ??
    `http://localhost:${defaultPort}`;

  const parsedUrl = new URL(rawUrl);
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error(`Unsupported URL protocol: ${parsedUrl.protocol}`);
  }

  return {
    baseUrl: parsedUrl.toString().replace(/\/+$/, ''),
    concurrency: toPositiveInt(
      parseArgValue(args, '--concurrency') ?? process.env.CONCURRENCY,
      20
    ),
    totalRequests: toPositiveInt(
      parseArgValue(args, '--requests') ?? process.env.TOTAL_REQUESTS,
      200
    ),
    tenantId: parseArgValue(args, '--tenant') ?? process.env.TENANT_ID ?? 'tenant-alpha',
    accountId: toPositiveInt(
      parseArgValue(args, '--account-id') ?? process.env.ACCOUNT_ID,
      1
    ),
    itemId: toPositiveInt(
      parseArgValue(args, '--item-id') ?? process.env.ITEM_ID,
      1
    ),
    quantity: toPositiveInt(
      parseArgValue(args, '--quantity') ?? process.env.QUANTITY,
      1
    ),
    reconcileEvery: toPositiveInt(
      parseArgValue(args, '--reconcile-every') ?? process.env.RECONCILE_EVERY,
      5
    ),
  };
}

function percentile(sorted: number[], pct: number): number {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil((pct / 100) * sorted.length) - 1;
  const index = Math.max(0, Math.min(sorted.length - 1, rank));
  return sorted[index];
}

async function sendSingleRequest(config: CliConfig, index: number): Promise<{
  ok: boolean;
  statusKey: string;
  latencyMs: number;
  error?: string;
}> {
  const start = performance.now();
  try {
    let response: Response;
    if (index % config.reconcileEvery === 0) {
      response = await fetch(`${config.baseUrl}/api/orders/reconcile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId: config.tenantId }),
      });
    } else if (index % 3 === 0) {
      response = await fetch(
        `${config.baseUrl}/api/orders/reservations?tenantId=${encodeURIComponent(config.tenantId)}&limit=25`
      );
    } else {
      response = await fetch(`${config.baseUrl}/api/orders/reservations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: config.tenantId,
          accountId: config.accountId,
          itemId: config.itemId,
          quantity: config.quantity,
        }),
      });
    }

    const latencyMs = performance.now() - start;
    const statusKey = String(response.status);
    if (response.ok) {
      await response.arrayBuffer();
      return { ok: true, statusKey, latencyMs };
    }

    const text = await response.text().catch(() => '');
    return {
      ok: false,
      statusKey,
      latencyMs,
      error: `HTTP ${response.status}: ${text.slice(0, 200)}`,
    };
  } catch (err: any) {
    const latencyMs = performance.now() - start;
    return {
      ok: false,
      statusKey: 'network_error',
      latencyMs,
      error: err?.message ? String(err.message) : String(err),
    };
  }
}

async function main() {
  const config = loadConfig();
  const latencies: number[] = [];
  const statusCounts: Record<string, number> = {};
  const sampleErrors = new Set<string>();
  let succeeded = 0;
  let failed = 0;
  let nextIndex = 0;

  const suiteStart = performance.now();

  const workers = Array.from({ length: Math.min(config.concurrency, config.totalRequests) }, async () => {
    while (true) {
      const current = nextIndex;
      nextIndex += 1;
      if (current >= config.totalRequests) {
        return;
      }

      const result = await sendSingleRequest(config, current);
      latencies.push(result.latencyMs);
      statusCounts[result.statusKey] = (statusCounts[result.statusKey] ?? 0) + 1;
      if (result.ok) {
        succeeded += 1;
      } else {
        failed += 1;
        if (result.error && sampleErrors.size < 10) {
          sampleErrors.add(result.error);
        }
      }
    }
  });

  await Promise.all(workers);

  const totalElapsedMs = performance.now() - suiteStart;
  const sortedLatencies = [...latencies].sort((a, b) => a - b);
  const minMs = sortedLatencies.length > 0 ? sortedLatencies[0] : 0;
  const avgMs =
    sortedLatencies.length > 0
      ? sortedLatencies.reduce((acc, v) => acc + v, 0) / sortedLatencies.length
      : 0;
  const p50Ms = percentile(sortedLatencies, 50);
  const p95Ms = percentile(sortedLatencies, 95);
  const p99Ms = percentile(sortedLatencies, 99);
  const rps = totalElapsedMs > 0 ? (config.totalRequests / (totalElapsedMs / 1000)) : 0;

  const summary = {
    target_url: config.baseUrl,
    concurrency: config.concurrency,
    total_requests: config.totalRequests,
    succeeded,
    failed,
    status_counts: statusCounts,
    elapsed_ms: Number(totalElapsedMs.toFixed(2)),
    approx_rps: Number(rps.toFixed(2)),
    latency_ms: {
      min: Number(minMs.toFixed(2)),
      avg: Number(avgMs.toFixed(2)),
      p50: Number(p50Ms.toFixed(2)),
      p95: Number(p95Ms.toFixed(2)),
      p99: Number(p99Ms.toFixed(2)),
    },
    sample_errors: Array.from(sampleErrors),
  };

  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
