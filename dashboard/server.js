'use strict';
/**
 * Real-Time Playwright Monitoring Dashboard Server (Zero Dependencies — Node.js built-ins only)
 *
 * Serves:
 *  • GET  /                          → dashboard/index.html (Chat360 | Ultimate Dashboard)
 *  • GET  /api/stream                → Server-Sent Events (SSE) live stream + initial snapshot + 15s heartbeat
 *  • POST /api/events                → Receives lifecycle events from reporters/realtime-reporter.js
 *  • GET  /api/state                 → Current live state (falls back to persisted live-state.json on restart)
 *  • GET  /api/history               → Filtered historical runs (Playwright + imported Selenium)
 *  • GET  /api/history/:runId        → Full run detail JSON
 *  • GET  /api/compare?base=&target= → Run comparison (newly failing, newly fixed, deltas)
 *  • GET  /api/audit-logs            → Parsed CampaignLaunches.csv & TemplateCreations.csv
 *  • GET  /api/artifacts?path=...    → Safely serves screenshots/videos/traces ONLY inside test-results/ or playwright-report/
 *  • GET  /playwright-report/*       → Serves Playwright's built-in HTML report statically
 *  • POST /api/import-selenium       → Non-destructively imports Selenium execution-history.json
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { sanitizeObject, redactString, stripAnsi } = require('../reporters/sanitizer');
const {
  REPORTING_DIR,
  loadHistory,
  loadLiveState,
  saveLiveState,
  saveRun,
  loadRun,
  filterHistory,
  compareRuns,
  importSeleniumHistory,
} = require('../reporters/history-store');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const DASHBOARD_HTML = path.join(__dirname, 'index.html');
const PLAYWRIGHT_REPORT_DIR = path.join(PROJECT_ROOT, 'playwright-report');
const TEST_RESULTS_DIR = path.join(PROJECT_ROOT, 'test-results');
const ARCHIVED_ARTIFACTS_DIR = path.join(REPORTING_DIR, 'artifacts');
const AUDIT_LOG_DIR = path.join(PROJECT_ROOT, 'test-output', 'execution-logs');
const AUTOMATION_LOG_FILE = path.join(PROJECT_ROOT, 'logs', 'automation.log');
const DEFAULT_SELENIUM_HISTORY = 'C:\\AAATTTTUUUULLL\\Project\\Chat360\\test-output\\Extend-Report\\execution-history.json';

function collectCodeIntel() {
  const walk = (dir, filterFn, acc = []) => {
    if (!fs.existsSync(dir)) return acc;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === 'node_modules' || ent.name === '_selftest') continue;
        walk(full, filterFn, acc);
      } else if (filterFn(ent.name, full)) {
        acc.push(full);
      }
    }
    return acc;
  };
  const countLines = (files) => files.reduce((sum, f) => {
    try { return sum + fs.readFileSync(f, 'utf8').split('\n').length; } catch (_) { return sum; }
  }, 0);

  const specFiles = walk(path.join(PROJECT_ROOT, 'tests'), (n) => n.endsWith('.spec.js'));
  const pageFiles = walk(path.join(PROJECT_ROOT, 'pages'), (n) => n.endsWith('.js'));
  const utilFiles = walk(path.join(PROJECT_ROOT, 'utils'), (n) => n.endsWith('.js'));
  const dataFiles = walk(path.join(PROJECT_ROOT, 'data'), (n) => n.endsWith('.js'));
  const apiFiles = walk(path.join(PROJECT_ROOT, 'api'), (n) => n.endsWith('.js'));
  const pageObjects = pageFiles.map((f) => path.basename(f, '.js')).sort();
  const totalLines = countLines([...specFiles, ...pageFiles, ...utilFiles, ...dataFiles, ...apiFiles]);

  return {
    specFiles: specFiles.length,
    pageObjectsCount: pageFiles.length,
    utilities: utilFiles.length,
    dataModules: dataFiles.length,
    apiModules: apiFiles.length,
    totalLines,
    pageObjects,
  };
}

function readAutomationLogTail(maxLines = 400) {
  if (!fs.existsSync(AUTOMATION_LOG_FILE)) return { exists: false, lines: [], updatedAt: null };
  let fd;
  try {
    const stat = fs.statSync(AUTOMATION_LOG_FILE);
    const maxBytes = 256 * 1024;
    const start = Math.max(0, stat.size - maxBytes);
    const length = stat.size - start;
    const buf = Buffer.alloc(length);
    fd = fs.openSync(AUTOMATION_LOG_FILE, 'r');
    fs.readSync(fd, buf, 0, length, start);
    let content = buf.toString('utf8');
    if (start > 0) {
      const firstNl = content.indexOf('\n');
      if (firstNl >= 0) content = content.slice(firstNl + 1);
    }
    const lines = content
      .replace(/\r\n/g, '\n')
      .split('\n')
      .filter(Boolean)
      .slice(-maxLines)
      .map((l) => redactString(stripAnsi(l), 600));
    return { exists: true, lines, updatedAt: stat.mtimeMs };
  } catch (_) {
    return { exists: false, lines: [], updatedAt: null };
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch (_) { /* ignore */ }
    }
  }
}

const HOST = process.env.DASHBOARD_HOST || '127.0.0.1';
const PORT = Number(process.env.DASHBOARD_PORT || 4360);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.zip': 'application/zip',
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
};

// In-memory live state initialized from disk so dashboard restarts retain latest state
let liveState = loadLiveState();
const sseClients = new Set();
const seenSeqByRun = new Map();

function sendJson(res, statusCode, payload) {
  const safe = sanitizeObject(payload);
  const body = JSON.stringify(safe);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function broadcast(eventName, data) {
  const safe = sanitizeObject(data);
  const chunk = `event: ${eventName}\ndata: ${JSON.stringify(safe)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(chunk);
    } catch (_) {
      sseClients.delete(res);
    }
  }
}

function readRequestBody(req, maxBytes = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function isInsideDir(targetPath, baseDir) {
  const resolved = path.resolve(targetPath);
  const base = path.resolve(baseDir);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) return false;
  try {
    if (fs.existsSync(resolved) && fs.existsSync(base)) {
      const realTarget = fs.realpathSync(resolved);
      const realBase = fs.realpathSync(base);
      return realTarget === realBase || realTarget.startsWith(realBase + path.sep);
    }
  } catch (_) {
    return false;
  }
  return true;
}

function parseCsvFile(filePath) {
  if (!fs.existsSync(filePath)) return { headers: [], rows: [] };
  const raw = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!raw) return { headers: [], rows: [] };

  const records = [];
  let row = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '"') {
      if (inQuotes && raw[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      row.push(redactString(cur, 500));
      cur = '';
    } else if (ch === '\n' && !inQuotes) {
      row.push(redactString(cur, 500));
      if (row.some((c) => c !== '')) records.push(row);
      row = [];
      cur = '';
    } else {
      cur += ch;
    }
  }
  row.push(redactString(cur, 500));
  if (row.some((c) => c !== '')) records.push(row);
  if (!records.length) return { headers: [], rows: [] };

  const headers = records[0];
  const rows = records.slice(1).reverse(); // newest first
  return { headers, rows };
}

function serveStaticFile(res, filePath, asDownload = false) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const headers = {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=60',
    };
    if (asDownload) {
      const safeName = path.basename(filePath).replace(/["\r\n]/g, '_');
      headers['Content-Disposition'] = `attachment; filename="${safeName}"`;
    }
    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(res);
  });
}

function applyEvent(event) {
  const { type, payload } = event || {};
  if (!type || !payload) return;

  // Deduplicate repeated HTTP event deliveries per runId
  if (event.runId && typeof event.seq === 'number') {
    let seen = seenSeqByRun.get(event.runId);
    if (!seen) {
      seen = new Set();
      seenSeqByRun.set(event.runId, seen);
      if (seenSeqByRun.size > 15) seenSeqByRun.delete(seenSeqByRun.keys().next().value);
    }
    if (seen.has(event.seq)) return;
    seen.add(event.seq);
  }

  if (type === 'run:begin' || type === 'run:end') {
    liveState = payload;
    saveLiveState(liveState);
    if (type === 'run:end') {
      saveRun(liveState);
    }
    broadcast(type, { state: liveState });
    return;
  }

  if (!liveState || liveState.runId !== event.runId) {
    // Recover from disk if a different run just started before server saw run:begin
    const fromDisk = loadLiveState();
    if (fromDisk && fromDisk.runId === event.runId) liveState = fromDisk;
  }
  if (!liveState) return;

  if (type === 'test:step') {
    if (payload.testId && Array.isArray(liveState.tests)) {
      const target = liveState.tests.find((t) => t.id === payload.testId);
      if (target) {
        target.currentStep = payload.currentStep || '';
        target.lastUpdated = payload.lastUpdated || Date.now();
      }
    }
    broadcast('test:step', payload);
    return;
  }

  if (type === 'test:begin' || type === 'test:end') {
    const incoming = payload.test;
    if (incoming && incoming.id) {
      if (!Array.isArray(liveState.tests)) liveState.tests = [];
      const idx = liveState.tests.findIndex((t) => t.id === incoming.id);
      if (idx >= 0) liveState.tests[idx] = incoming;
      else liveState.tests.push(incoming);
    }
    // Reconcile any drifted row status against reporter's authoritative status snapshot
    if (Array.isArray(payload.statuses) && Array.isArray(liveState.tests)) {
      const byId = new Map(payload.statuses.map(([id, st, r]) => [id, { st, r }]));
      for (const t of liveState.tests) {
        const ref = byId.get(t.id);
        if (ref && t.status !== ref.st) {
          t.status = ref.st;
          t.maxRetrySeen = Math.max(t.maxRetrySeen || 0, ref.r || 0);
        }
      }
    }
    if (payload.summary) liveState.summary = payload.summary;
    if (payload.suites) liveState.suites = payload.suites;
    if (payload.environments) liveState.environments = payload.environments;
    if (payload.browsersSummary) liveState.browsersSummary = payload.browsersSummary;
    if (payload.envBrowserMatrix) liveState.envBrowserMatrix = payload.envBrowserMatrix;
    if (payload.duration !== undefined) liveState.duration = payload.duration;
    if (Array.isArray(payload.timelineItems) && payload.timelineItems.length) {
      if (!Array.isArray(liveState.timeline)) liveState.timeline = [];
      const existingSeq = new Set(liveState.timeline.map((x) => x.seq));
      for (const item of payload.timelineItems) {
        if (!existingSeq.has(item.seq)) liveState.timeline.unshift(item);
      }
      liveState.timeline.sort((a, b) => (b.seq || 0) - (a.seq || 0));
      if (liveState.timeline.length > 300) liveState.timeline.length = 300;
    }
    liveState.lastUpdated = Date.now();
    if (payload.log) {
      if (!Array.isArray(liveState.logs)) liveState.logs = [];
      liveState.logs.push(payload.log);
      if (liveState.logs.length > 500) liveState.logs = liveState.logs.slice(-500);
    }
    broadcast(type, payload);
    return;
  }

  if (type === 'log' && payload.log) {
    if (!Array.isArray(liveState.logs)) liveState.logs = [];
    liveState.logs.push(payload.log);
    if (liveState.logs.length > 500) liveState.logs = liveState.logs.slice(-500);
    broadcast('log', { log: payload.log });
    return;
  }

  if (type === 'run:error' && payload.error) {
    if (!Array.isArray(liveState.errors)) liveState.errors = [];
    liveState.errors.push(payload.error);
    if (payload.log) {
      if (!Array.isArray(liveState.logs)) liveState.logs = [];
      liveState.logs.push(payload.log);
    }
    broadcast('run:error', payload);
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${PORT}`}`);
    let pathname;
    try {
      pathname = decodeURIComponent(reqUrl.pathname);
    } catch (_) {
      return sendJson(res, 400, { error: 'Malformed request path' });
    }

    // Health check
    if (pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        uptime: process.uptime(),
        sseClients: sseClients.size,
        activeRunId: liveState?.runId || null,
        activeStatus: liveState?.status || null,
        reportingDir: REPORTING_DIR,
      });
    }

    // Dashboard SPA
    if (pathname === '/' || pathname === '/index.html') {
      return serveStaticFile(res, DASHBOARD_HTML);
    }

    // Real-time SSE stream
    if (pathname === '/api/stream') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(': connected\n\n');
      const snapshot = liveState || loadLiveState();
      res.write(`event: state\ndata: ${JSON.stringify(sanitizeObject({ state: snapshot, serverTime: Date.now() }))}\n\n`);
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      res.on('error', () => sseClients.delete(res));
      return;
    }

    // Reporter event ingestion
    if (pathname === '/api/events' && req.method === 'POST') {
      const raw = await readRequestBody(req);
      let event;
      try {
        event = JSON.parse(raw || '{}');
      } catch (_) {
        return sendJson(res, 400, { error: 'Invalid JSON payload' });
      }
      if (!event || typeof event !== 'object' || Array.isArray(event)) {
        return sendJson(res, 400, { error: 'Event payload must be a JSON object' });
      }
      applyEvent(event);
      return sendJson(res, 200, { ok: true });
    }

    // Current state snapshot (refresh / restart recovery + auto-heal from disk if newer)
    if (pathname === '/api/state' && req.method === 'GET') {
      const disk = loadLiveState();
      if (disk && (!liveState || (disk.lastUpdated || 0) > (liveState.lastUpdated || 0) || (disk.runId === liveState.runId && disk.status !== 'running' && liveState.status === 'running'))) {
        liveState = disk;
      }
      return sendJson(res, 200, { state: liveState, serverTime: Date.now() });
    }

    // History list with filters
    if (pathname === '/api/history' && req.method === 'GET') {
      const filters = {
        environment: reqUrl.searchParams.get('environment') || undefined,
        suite: reqUrl.searchParams.get('suite') || undefined,
        browser: reqUrl.searchParams.get('browser') || undefined,
        runId: reqUrl.searchParams.get('runId') || undefined,
        buildNumber: reqUrl.searchParams.get('buildNumber') || undefined,
        source: reqUrl.searchParams.get('source') || undefined,
        dateFrom: reqUrl.searchParams.get('dateFrom') || undefined,
        dateTo: reqUrl.searchParams.get('dateTo') || undefined,
      };
      const hasFilter = Object.values(filters).some(Boolean);
      const runs = hasFilter ? filterHistory(filters) : loadHistory().runs;
      return sendJson(res, 200, { runs, total: runs.length });
    }

    // Single historical run details
    if (pathname.startsWith('/api/history/') && req.method === 'GET') {
      const runId = pathname.slice('/api/history/'.length);
      const run = loadRun(runId);
      if (!run) return sendJson(res, 404, { error: 'Run not found' });
      return sendJson(res, 200, run);
    }

    // Compare two runs
    if (pathname === '/api/compare' && req.method === 'GET') {
      const base = reqUrl.searchParams.get('base');
      const target = reqUrl.searchParams.get('target');
      if (!base || !target) return sendJson(res, 400, { error: 'Both base and target runIds are required' });
      const result = compareRuns(base, target);
      if (!result) return sendJson(res, 404, { error: 'One or both runs not found' });
      return sendJson(res, 200, result);
    }

    // Audit CSV logs (CampaignLaunches.csv & TemplateCreations.csv)
    if (pathname === '/api/audit-logs' && req.method === 'GET') {
      return sendJson(res, 200, {
        campaigns: parseCsvFile(path.join(AUDIT_LOG_DIR, 'CampaignLaunches.csv')),
        templates: parseCsvFile(path.join(AUDIT_LOG_DIR, 'TemplateCreations.csv')),
      });
    }

    // Dynamic codebase metrics for Overview "CODE INTELLIGENCE & COVERAGE"
    if (pathname === '/api/code-intel' && req.method === 'GET') {
      return sendJson(res, 200, collectCodeIntel());
    }

    // Sanitized tail of logs/automation.log for "LIVE LOGS"
    if (pathname === '/api/logs' && req.method === 'GET') {
      const limit = Math.min(1000, Math.max(50, Number(reqUrl.searchParams.get('limit') || 400)));
      return sendJson(res, 200, readAutomationLogTail(limit));
    }

    // Safe artifact serving (screenshots, videos, traces) — strictly confined to test-results/ & playwright-report/
    if (pathname === '/api/artifacts' && (req.method === 'GET' || req.method === 'HEAD')) {
      const relPath = reqUrl.searchParams.get('path') || '';
      if (!relPath || relPath.includes('\0')) {
        return sendJson(res, 400, { error: 'Invalid artifact path' });
      }
      const target = path.resolve(PROJECT_ROOT, relPath);
      if (!isInsideDir(target, TEST_RESULTS_DIR) && !isInsideDir(target, PLAYWRIGHT_REPORT_DIR) && !isInsideDir(target, ARCHIVED_ARTIFACTS_DIR)) {
        return sendJson(res, 403, { error: 'Forbidden artifact path' });
      }
      const asDownload = reqUrl.searchParams.get('download') === '1';
      return serveStaticFile(res, target, asDownload);
    }

    // Non-destructive Selenium execution-history.json import
    if (pathname === '/api/import-selenium' && req.method === 'POST') {
      const raw = await readRequestBody(req);
      let body = {};
      try { body = raw ? JSON.parse(raw) : {}; } catch (_) { body = {}; }
      const sourcePath = body.path || process.env.SELENIUM_HISTORY_PATH || DEFAULT_SELENIUM_HISTORY;
      if (typeof sourcePath !== 'string' || !sourcePath.toLowerCase().endsWith('.json')) {
        return sendJson(res, 400, { error: 'sourcePath must point to a .json file' });
      }
      const summary = importSeleniumHistory(sourcePath);
      broadcast('history:updated', summary);
      return sendJson(res, 200, summary);
    }

    // Static serving of Playwright's native HTML report
    if ((pathname === '/playwright-report' || pathname === '/playwright-report/') && (req.method === 'GET' || req.method === 'HEAD')) {
      return serveStaticFile(res, path.join(PLAYWRIGHT_REPORT_DIR, 'index.html'));
    }
    if (pathname.startsWith('/playwright-report/') && (req.method === 'GET' || req.method === 'HEAD')) {
      const sub = pathname.slice('/playwright-report/'.length);
      const target = path.resolve(PLAYWRIGHT_REPORT_DIR, sub);
      if (!isInsideDir(target, PLAYWRIGHT_REPORT_DIR)) {
        return sendJson(res, 403, { error: 'Forbidden path' });
      }
      return serveStaticFile(res, target);
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    if (res.writableEnded || res.destroyed) return;
    sendJson(res, 500, { error: redactString(err.message || 'Internal error', 300) });
  }
});

// 15s SSE heartbeat so proxies/browsers keep the connection alive cleanly
setInterval(() => {
  for (const res of sseClients) {
    try {
      res.write(': heartbeat\n\n');
    } catch (_) {
      sseClients.delete(res);
    }
  }
}, 15_000).unref();

server.on('error', (err) => {
  // eslint-disable-next-line no-console
  console.error(`[dashboard] Server failed to start on http://${HOST}:${PORT}: ${err.message}`);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  // eslint-disable-next-line no-console
  console.log(`[dashboard] Chat360 Real-Time Monitoring Dashboard listening at http://${HOST}:${PORT}`);
  // eslint-disable-next-line no-console
  console.log(`[dashboard] Live SSE stream: http://${HOST}:${PORT}/api/stream`);
  // eslint-disable-next-line no-console
  console.log(`[dashboard] Reporting store: ${REPORTING_DIR}`);
});

// Graceful shutdown
function shutdown() {
  for (const res of sseClients) {
    try { res.end(); } catch (_) { /* ignore */ }
  }
  sseClients.clear();
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
