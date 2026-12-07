#!/usr/bin/env node
/**
 * Zero-dependency in-memory Stress Test mock API server for manually testing
 * AirREST Load & Stress Test flows (Breaking Point, Saturation, Auto-Stop,
 * Recovery Phase, and Collection multi-step journeys).
 *
 * Usage:
 *   npm run mock:stress
 *   PORT=8788 SOFT_CAP=40 HARD_CAP=120 node scripts/mock/mock-stress-server.mjs
 */

import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.PORT || 8788);
const HOST = process.env.HOST || '127.0.0.1';

const defaultConfig = () => ({
  softCap: Number(process.env.SOFT_CAP || 40),
  hardCap: Number(process.env.HARD_CAP || 120),
  baseDelayMs: Number(process.env.BASE_DELAY_MS || 12),
  maxExtraDelayMs: Number(process.env.MAX_EXTRA_DELAY_MS || 380),
  rpsLimit: Number(process.env.RPS_LIMIT || 0), // 0 = disabled; concurrency governs saturation
  errorStatusCode: Number(process.env.ERROR_STATUS_CODE || 503),
});

let config = defaultConfig();

// Live telemetry state
let inFlight = 0;
let peakInFlight = 0;
let peakRps = 0;
let totalRequests = 0;
let totalErrors = 0;
let totalSaturated = 0;
const recentTimestamps = []; // ms timestamps within the last 1000ms
const byEndpoint = new Map();

function pruneAndCountRps(nowMs) {
  const cutoff = nowMs - 1000;
  while (recentTimestamps.length > 0 && recentTimestamps[0] < cutoff) {
    recentTimestamps.shift();
  }
  return recentTimestamps.length;
}

function recordEndpointStat(key, isError) {
  let stat = byEndpoint.get(key);
  if (!stat) {
    stat = { requests: 0, errors: 0 };
    byEndpoint.set(key, stat);
  }
  stat.requests += 1;
  if (isError) stat.errors += 1;
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function computeSimulatedBehavior({
  currentInFlight,
  currentRps,
  softCap,
  hardCap,
  baseDelayMs,
  maxExtraDelayMs,
  rpsLimit,
  delayMultiplier = 1,
  capacityMultiplier = 1,
  allowErrors = true,
}) {
  const effSoft = Math.max(1, Math.round(softCap * capacityMultiplier));
  const effHard = Math.max(effSoft + 1, Math.round(hardCap * capacityMultiplier));

  const jitter = Math.round(Math.random() * 6);
  let delayMs = Math.max(1, Math.round(baseDelayMs * delayMultiplier)) + jitter;
  let saturated = false;
  let shouldError = false;
  let reason = 'healthy';

  if (currentInFlight > effSoft) {
    saturated = true;
    const span = Math.max(1, effHard - effSoft);
    const ratio = Math.min(2, (currentInFlight - effSoft) / span);
    // Quadratic ramp makes throughput plateau + P95 spike visibly in charts
    delayMs += Math.round(maxExtraDelayMs * delayMultiplier * Math.min(1.5, ratio * ratio + 0.2 * ratio));
    reason = 'concurrency_saturation';
  }

  if (allowErrors) {
    if (rpsLimit > 0 && currentRps > rpsLimit) {
      const rpsOver = (currentRps - rpsLimit) / Math.max(1, rpsLimit);
      if (Math.random() < Math.min(0.95, 0.25 + rpsOver * 0.7)) {
        shouldError = true;
        reason = 'rps_limit_exceeded';
      }
    }
    if (!shouldError && currentInFlight > effHard) {
      const overloadRatio = (currentInFlight - effHard) / Math.max(1, effHard * 0.5);
      const errProb = Math.min(0.9, 0.2 + overloadRatio * 0.65);
      if (Math.random() < errProb) {
        shouldError = true;
        reason = 'hard_capacity_exceeded';
      }
    }
  }

  return { delayMs, saturated, shouldError, reason, effSoft, effHard };
}

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveRouteOverrides(urlObj) {
  const numParam = (name, fallback) => {
    const raw = urlObj.searchParams.get(name);
    if (raw === null) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
  };
  return {
    softCap: numParam('softCap', config.softCap),
    hardCap: Math.max(1, numParam('hardCap', config.hardCap)),
    baseDelayMs: numParam('baseDelayMs', config.baseDelayMs),
    maxExtraDelayMs: numParam('maxExtraDelayMs', config.maxExtraDelayMs),
    rpsLimit: numParam('rpsLimit', config.rpsLimit),
  };
}

function buildMetricsSnapshot() {
  const nowMs = Date.now();
  const currentRps = pruneAndCountRps(nowMs);
  return {
    status: 'ok',
    uptimeSec: Math.round(process.uptime()),
    config,
    live: {
      inFlight,
      currentRps,
      peakInFlight,
      peakRps,
      totalRequests,
      totalErrors,
      totalSaturated,
      errorRatePct: totalRequests > 0 ? Number(((totalErrors / totalRequests) * 100).toFixed(2)) : 0,
    },
    endpoints: Object.fromEntries(byEndpoint.entries()),
  };
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
    });
    res.end();
    return;
  }

  const urlObj = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const pathname = urlObj.pathname;
  const method = (req.method || 'GET').toUpperCase();
  const endpointKey = `${method} ${pathname}`;

  // Control & telemetry routes do not trigger artificial overload
  if (pathname === '/' || pathname === '/health') {
    return sendJson(res, 200, {
      service: 'AirREST Mock Stress Server',
      ...buildMetricsSnapshot(),
      routes: {
        setup: 'POST /api/auth/token (fast token issue, skips overload simulation)',
        catalogList: 'GET /api/catalog/items (standard load + breaking point)',
        catalogDetail: 'GET /api/catalog/items/:id (standard detail lookup)',
        createOrder: 'POST /api/orders (heavier write path, breaks ~20% earlier)',
        saturateOnly: 'GET /api/saturate (latency saturation without 5xx errors)',
        alwaysOk: 'GET /api/always-ok (baseline ~5ms, 0% errors)',
        metrics: 'GET /_metrics (live telemetry)',
        control: 'POST /_control (update softCap, hardCap, baseDelayMs, maxExtraDelayMs, rpsLimit, errorStatusCode)',
        reset: 'POST /_reset (reset counters & restore defaults)',
      },
    });
  }

  if (method === 'GET' && pathname === '/_metrics') {
    return sendJson(res, 200, buildMetricsSnapshot());
  }

  if (method === 'POST' && pathname === '/_reset') {
    config = defaultConfig();
    peakInFlight = 0;
    peakRps = 0;
    totalRequests = 0;
    totalErrors = 0;
    totalSaturated = 0;
    recentTimestamps.length = 0;
    byEndpoint.clear();
    return sendJson(res, 200, { reset: true, ...buildMetricsSnapshot() });
  }

  if (method === 'POST' && pathname === '/_control') {
    const body = await readJsonBody(req);
    if (typeof body.softCap === 'number' && body.softCap >= 1) config.softCap = Math.round(body.softCap);
    if (typeof body.hardCap === 'number' && body.hardCap >= 1) config.hardCap = Math.round(body.hardCap);
    if (typeof body.baseDelayMs === 'number' && body.baseDelayMs >= 0) config.baseDelayMs = Math.round(body.baseDelayMs);
    if (typeof body.maxExtraDelayMs === 'number' && body.maxExtraDelayMs >= 0) config.maxExtraDelayMs = Math.round(body.maxExtraDelayMs);
    if (typeof body.rpsLimit === 'number' && body.rpsLimit >= 0) config.rpsLimit = Math.round(body.rpsLimit);
    if (typeof body.errorStatusCode === 'number' && body.errorStatusCode >= 400 && body.errorStatusCode <= 599) {
      config.errorStatusCode = Math.round(body.errorStatusCode);
    }
    return sendJson(res, 200, { updated: true, config });
  }

  if (method === 'POST' && pathname === '/api/auth/token') {
    await readJsonBody(req);
    await waitMs(8);
    totalRequests += 1;
    recordEndpointStat(endpointKey, false);
    const token = `stress_tok_${crypto.randomBytes(12).toString('hex')}`;
    return sendJson(res, 200, {
      access_token: token,
      token_type: 'Bearer',
      expires_in: 3600,
    });
  }

  // Track active concurrency and 1s RPS for simulated endpoints
  inFlight += 1;
  if (inFlight > peakInFlight) peakInFlight = inFlight;
  const nowMs = Date.now();
  recentTimestamps.push(nowMs);
  const currentRps = pruneAndCountRps(nowMs);
  if (currentRps > peakRps) peakRps = currentRps;
  totalRequests += 1;

  try {
    const overrides = resolveRouteOverrides(urlObj);

    if (method === 'GET' && pathname === '/api/always-ok') {
      await waitMs(5);
      recordEndpointStat(endpointKey, false);
      return sendJson(res, 200, {
        ok: true,
        mode: 'always-ok',
        inFlight,
        currentRps,
      });
    }

    if (method === 'GET' && pathname === '/api/saturate') {
      const sim = computeSimulatedBehavior({
        currentInFlight: inFlight,
        currentRps,
        ...overrides,
        allowErrors: false,
      });
      if (sim.saturated) totalSaturated += 1;
      await waitMs(sim.delayMs);
      recordEndpointStat(endpointKey, false);
      return sendJson(res, 200, {
        ok: true,
        mode: 'saturation-only',
        delayMs: sim.delayMs,
        saturated: sim.saturated,
        inFlight,
        currentRps,
      });
    }

    const isOrderWrite = method === 'POST' && pathname === '/api/orders';
    const isCatalogDetail = method === 'GET' && pathname.startsWith('/api/catalog/items/');
    const isCatalogList = method === 'GET' && pathname === '/api/catalog/items';

    if (isOrderWrite) {
      await readJsonBody(req);
    }

    if (isOrderWrite || isCatalogDetail || isCatalogList) {
      const sim = computeSimulatedBehavior({
        currentInFlight: inFlight,
        currentRps,
        ...overrides,
        delayMultiplier: isOrderWrite ? 1.6 : isCatalogDetail ? 1.25 : 1,
        capacityMultiplier: isOrderWrite ? 0.8 : 1,
        allowErrors: true,
      });
      if (sim.saturated) totalSaturated += 1;
      await waitMs(sim.delayMs);

      if (sim.shouldError) {
        totalErrors += 1;
        recordEndpointStat(endpointKey, true);
        const status = sim.reason === 'rps_limit_exceeded' ? 429 : config.errorStatusCode;
        return sendJson(res, status, {
          error: status === 429 ? 'Too Many Requests' : 'Service Unavailable',
          reason: sim.reason,
          inFlight,
          currentRps,
          softCap: sim.effSoft,
          hardCap: sim.effHard,
          delayMs: sim.delayMs,
        });
      }

      recordEndpointStat(endpointKey, false);
      if (isOrderWrite) {
        return sendJson(res, 201, {
          orderId: `ord_${crypto.randomBytes(6).toString('hex')}`,
          status: 'created',
          saturated: sim.saturated,
          delayMs: sim.delayMs,
          inFlight,
        });
      }
      if (isCatalogDetail) {
        const itemId = decodeURIComponent(pathname.slice('/api/catalog/items/'.length)) || 'item-1';
        return sendJson(res, 200, {
          id: itemId,
          name: `Sample Item ${itemId}`,
          price: 29.99,
          inStock: true,
          saturated: sim.saturated,
          delayMs: sim.delayMs,
        });
      }
      return sendJson(res, 200, {
        items: [
          { id: 'item-42', name: 'Mechanical Keyboard', price: 129.0 },
          { id: 'item-88', name: 'USB-C Dock', price: 79.5 },
        ],
        saturated: sim.saturated,
        delayMs: sim.delayMs,
        inFlight,
      });
    }

    recordEndpointStat(endpointKey, true);
    totalErrors += 1;
    return sendJson(res, 404, { error: 'Not Found', path: pathname });
  } finally {
    inFlight = Math.max(0, inFlight - 1);
  }
});

// Keep high-concurrency HTTP keep-alive stable under burst VUs
server.keepAliveTimeout = 60_000;
server.headersTimeout = 65_000;
server.maxRequestsPerSocket = 0;

if (import.meta.url === `file://${process.argv[1]}`) {
  server.listen(PORT, HOST, () => {
    console.log('');
    console.log('==============================================================');
    console.log(' AirREST Mock Stress Test Server');
    console.log(` Listening on http://${HOST}:${PORT}`);
    console.log('--------------------------------------------------------------');
    console.log(` Soft Cap (Latency Saturation) : ${config.softCap} concurrent in-flight`);
    console.log(` Hard Cap (5xx Breaking Point) : ${config.hardCap} concurrent in-flight`);
    console.log(` Base Delay / Max Extra Delay  : ${config.baseDelayMs}ms / +${config.maxExtraDelayMs}ms`);
    console.log(` RPS Limit (0 = disabled)      : ${config.rpsLimit}`);
    console.log('--------------------------------------------------------------');
    console.log(' Suggested Stress Test preset in AirREST:');
    console.log('   Start VUs: 10 | Step +VUs: 30 | Hold: 5s | Max VUs: 300');
    console.log('   Stop on Error > 10% (5s rolling) | Recovery: ON (10s)');
    console.log('==============================================================');
    console.log('');
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

export { server, buildMetricsSnapshot, computeSimulatedBehavior };
