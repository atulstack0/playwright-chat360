'use strict';
/**
 * Persistent Execution History Store – replaces Java `ExecutionHistoryManager` & `HistoryManager`.
 *
 *  • Stores each run immutably in  test-output/reporting/runs/<runId>.json
 *  • Maintains summary index in   test-output/reporting/history.json  (never overwrites prior runs)
 *  • Maintains latest live state in test-output/reporting/live-state.json (recovers across refresh/restart)
 *  • Imports historical Selenium execution records (source: 'selenium') without touching the original repo
 *  • Supports comparing any two runs (newly failing, newly fixed, pass-rate delta, duration delta)
 */
const fs = require('fs');
const path = require('path');
const { sanitizeObject, sanitizeUrl } = require('./sanitizer');

const REPORTING_DIR = path.resolve(__dirname, '..', 'test-output', 'reporting');
const RUNS_DIR = path.join(REPORTING_DIR, 'runs');
const HISTORY_FILE = path.join(REPORTING_DIR, 'history.json');
const LIVE_STATE_FILE = path.join(REPORTING_DIR, 'live-state.json');
const MAX_HISTORY_RUNS = 200;

function ensureDirs() {
  fs.mkdirSync(RUNS_DIR, { recursive: true });
}

/** Atomic write via temp file + rename so concurrent readers never see half-written JSON. */
function writeJsonAtomic(filePath, data) {
  ensureDirs();
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  let lastErr;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      fs.renameSync(tmp, filePath);
      return;
    } catch (err) {
      lastErr = err;
      if (err && (err.code === 'EPERM' || err.code === 'EACCES' || err.code === 'EBUSY') && attempt < 4) {
        const delayMs = 15 * (attempt + 1);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delayMs);
        continue;
      }
      break;
    }
  }
  try {
    fs.unlinkSync(tmp);
  } catch (_) {
    /* ignore cleanup failure */
  }
  throw lastErr;
}

function readJsonSafe(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch (_) {
    /* corrupt or unreadable file falls back cleanly */
  }
  return fallback;
}

function summarizeRun(run) {
  return {
    runId: run.runId,
    source: run.source || 'playwright',
    status: run.status || 'completed',
    environment: run.environment || 'unknown',
    baseUrl: sanitizeUrl(run.baseUrl || ''),
    profile: run.profile || 'default',
    browsers: run.browsers || [],
    suites: Object.keys(run.suites || {}),
    suiteLabel: run.suiteLabel || (Object.keys(run.suites || {}).length === 1 ? Object.keys(run.suites)[0] : run.profile || 'All Suites'),
    trigger: run.trigger || 'local',
    buildNumber: run.buildNumber || null,
    startTime: run.startTime,
    endTime: run.endTime,
    duration: run.duration || 0,
    total: run.summary?.total || 0,
    passed: run.summary?.passed || 0,
    failed: run.summary?.failed || 0,
    skipped: run.summary?.skipped || 0,
    flaky: run.summary?.flaky || 0,
    retried: run.summary?.retried || 0,
    blocked: run.summary?.blocked || 0,
    interrupted: run.summary?.interrupted || 0,
    passPercentage: run.summary?.passPercentage ?? 0,
  };
}

function loadHistory() {
  return readJsonSafe(HISTORY_FILE, { version: 2, lastUpdated: Date.now(), runs: [] });
}

function saveLiveState(state) {
  writeJsonAtomic(LIVE_STATE_FILE, sanitizeObject(state));
}

function loadLiveState() {
  return readJsonSafe(LIVE_STATE_FILE, null);
}

function saveRun(run) {
  ensureDirs();
  const safeRun = sanitizeObject(run);
  const runFile = path.join(RUNS_DIR, `${safeRun.runId.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`);
  writeJsonAtomic(runFile, safeRun);

  const history = loadHistory();
  const entry = summarizeRun(safeRun);
  const idx = history.runs.findIndex((r) => r.runId === entry.runId);
  if (idx >= 0) {
    // Update the in-progress entry for this exact runId (never touch any other run)
    history.runs[idx] = entry;
  } else {
    history.runs.unshift(entry);
  }
  // Keep newest first; cap index size while leaving run JSON files intact on disk
  history.runs.sort((a, b) => (b.startTime || 0) - (a.startTime || 0));
  if (history.runs.length > MAX_HISTORY_RUNS) {
    history.runs = history.runs.slice(0, MAX_HISTORY_RUNS);
  }
  history.lastUpdated = Date.now();
  writeJsonAtomic(HISTORY_FILE, history);
  return entry;
}

function loadRun(runId) {
  if (!runId || /[\\/]|\.\./.test(String(runId))) return null;
  const runFile = path.join(RUNS_DIR, `${String(runId).replace(/[^a-zA-Z0-9._-]/g, '_')}.json`);
  return readJsonSafe(runFile, null);
}

function filterHistory(filters = {}) {
  const { runs } = loadHistory();
  const fromTs = filters.dateFrom ? new Date(filters.dateFrom).getTime() : NaN;
  const rawTo = filters.dateTo ? String(filters.dateTo).trim() : '';
  const toTs = rawTo ? new Date(rawTo.includes('T') ? rawTo : `${rawTo}T23:59:59.999Z`).getTime() : NaN;
  return runs.filter((r) => {
    if (filters.environment && String(r.environment || '').toLowerCase() !== filters.environment.toLowerCase()) return false;
    if (filters.suite && !(r.suites || []).some((s) => s.toLowerCase().includes(filters.suite.toLowerCase())) &&
        !String(r.suiteLabel || '').toLowerCase().includes(filters.suite.toLowerCase())) return false;
    if (filters.browser && !(r.browsers || []).some((b) => b.toLowerCase().includes(filters.browser.toLowerCase()))) return false;
    if (filters.runId && !String(r.runId || '').toLowerCase().includes(filters.runId.toLowerCase())) return false;
    if (filters.buildNumber && !String(r.buildNumber || '').toLowerCase().includes(filters.buildNumber.toLowerCase())) return false;
    if (filters.source && r.source !== filters.source) return false;
    if (!Number.isNaN(fromTs) && r.startTime && r.startTime < fromTs) return false;
    if (!Number.isNaN(toTs) && r.startTime && r.startTime > toTs) return false;
    return true;
  });
}

function normalizeStatus(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'pass' || s === 'passed' || s === 'flaky') return 'passed';
  if (s === 'fail' || s === 'failed' || s === 'timedout') return 'failed';
  if (s === 'skip' || s === 'skipped') return 'skipped';
  return s || 'unknown';
}

/** Compares two persisted runs (base -> target): newly failing, newly fixed, deltas. */
function compareRuns(baseId, targetId) {
  const base = loadRun(baseId);
  const target = loadRun(targetId);
  if (!base || !target) return null;

  const baseMap = new Map();
  for (const t of base.tests || []) {
    baseMap.set(`${t.suite}::${t.browser || 'chrome'}::${t.title}`, t);
  }
  const targetMap = new Map();
  for (const t of target.tests || []) {
    targetMap.set(`${t.suite}::${t.browser || 'chrome'}::${t.title}`, t);
  }

  const newlyFailing = [];
  const newlyFixed = [];
  const stillFailing = [];
  const addedTests = [];
  const removedTests = [];

  for (const [key, t] of targetMap.entries()) {
    const prev = baseMap.get(key);
    const curNorm = normalizeStatus(t.status);
    if (!prev) {
      addedTests.push({ title: t.title, suite: t.suite, status: t.status });
      continue;
    }
    const prevNorm = normalizeStatus(prev.status);
    if (prevNorm !== 'failed' && curNorm === 'failed') {
      newlyFailing.push({ title: t.title, suite: t.suite, from: prev.status, to: t.status, error: t.error?.message || '' });
    } else if (prevNorm === 'failed' && curNorm === 'passed') {
      newlyFixed.push({ title: t.title, suite: t.suite, from: prev.status, to: t.status });
    } else if (prevNorm === 'failed' && curNorm === 'failed') {
      stillFailing.push({ title: t.title, suite: t.suite, error: t.error?.message || '' });
    }
  }
  for (const [key, t] of baseMap.entries()) {
    if (!targetMap.has(key)) {
      removedTests.push({ title: t.title, suite: t.suite, status: t.status });
    }
  }

  return {
    base: summarizeRun(base),
    target: summarizeRun(target),
    delta: {
      passPercentage: Number(((target.summary?.passPercentage || 0) - (base.summary?.passPercentage || 0)).toFixed(2)),
      passed: (target.summary?.passed || 0) - (base.summary?.passed || 0),
      failed: (target.summary?.failed || 0) - (base.summary?.failed || 0),
      duration: (target.duration || 0) - (base.duration || 0),
    },
    newlyFailing,
    newlyFixed,
    stillFailing,
    addedTests,
    removedTests,
  };
}

/**
 * One-time safe import of Selenium `execution-history.json` into Playwright history store.
 * Preserves every historical execution with source='selenium' and never overwrites existing records.
 */
function importSeleniumHistory(seleniumHistoryPath) {
  if (!seleniumHistoryPath || !fs.existsSync(seleniumHistoryPath)) {
    return { imported: 0, skipped: 0, reason: 'File not found' };
  }
  const raw = readJsonSafe(seleniumHistoryPath, null);
  const executions = raw && Array.isArray(raw.executions) ? raw.executions : [];
  let imported = 0;
  let skipped = 0;

  for (let idx = 0; idx < executions.length; idx += 1) {
    const exec = executions[idx];
    const parsedTs = Date.parse(exec.timestamp);
    const idSuffix = exec.id || (Number.isFinite(parsedTs) ? parsedTs : `unknown_${idx}`);
    const runId = `selenium_${idSuffix}`;
    const existing = loadRun(runId);
    if (existing) {
      skipped += 1;
      continue;
    }

    const startTime = Date.parse(exec.timestamp) || Date.now();
    const duration = Number(exec.duration || 0);
    const total = Number(exec.totalRuns || (exec.tests || []).length || 0);
    const passed = Number(exec.passed || 0);
    const failed = Number(exec.failed || 0);
    const skippedCount = Number(exec.skipped || 0);
    const passPct = total > 0 ? Number(((passed / total) * 100).toFixed(2)) : 0;

    const run = {
      runId,
      source: 'selenium',
      status: failed > 0 ? 'failed' : 'passed',
      environment: String(exec.environment || 'unknown').toLowerCase(),
      baseUrl: '',
      profile: 'selenium-testng',
      suiteLabel: exec.suite || 'Selenium Suite',
      trigger: 'imported-selenium',
      buildNumber: null,
      browsers: ['chrome'],
      startTime,
      endTime: startTime + duration,
      duration,
      summary: {
        total,
        passed,
        failed,
        running: 0,
        pending: 0,
        queued: 0,
        skipped: skippedCount,
        retried: 0,
        flaky: 0,
        blocked: 0,
        passPercentage: passPct,
      },
      suites: {
        [exec.suite || 'Selenium Suite']: {
          name: exec.suite || 'Selenium Suite',
          total,
          passed,
          failed,
          running: 0,
          pending: 0,
          skipped: skippedCount,
          startTime,
          endTime: startTime + duration,
          duration,
          status: failed > 0 ? 'failed' : 'passed',
          passPercentage: passPct,
        },
      },
      environments: {
        [String(exec.environment || 'unknown').toLowerCase()]: {
          name: String(exec.environment || 'unknown').toLowerCase(),
          baseUrl: '',
          total,
          passed,
          failed,
          running: 0,
          duration,
          lastExecutionTime: startTime,
          status: failed > 0 ? 'failed' : 'passed',
          passPercentage: passPct,
        },
      },
      browsersSummary: {
        chrome: { name: 'chrome', version: 'Selenium', total, passed, failed, running: 0, duration, passPercentage: passPct },
      },
      tests: (exec.tests || []).map((t, i) => {
        const s = String(t.status || '').toLowerCase();
        const status = s === 'pass' ? 'passed' : s === 'fail' ? 'failed' : s === 'skip' ? 'skipped' : s || 'unknown';
        return {
          id: `${runId}_t${i}`,
          title: t.name,
          suite: t.suite || exec.suite || 'Selenium Suite',
          file: '',
          environment: String(exec.environment || 'unknown').toLowerCase(),
          browser: 'chrome',
          status,
          startTime,
          endTime: startTime + Number(t.duration || 0),
          duration: Number(t.duration || 0),
          retry: 0,
          error: null,
          attachments: [],
          logs: [],
        };
      }),
      logs: [],
      errors: [],
    };
    saveRun(run);
    imported += 1;
  }

  return { imported, skipped, totalFound: executions.length };
}

module.exports = {
  REPORTING_DIR,
  RUNS_DIR,
  HISTORY_FILE,
  LIVE_STATE_FILE,
  loadHistory,
  saveLiveState,
  loadLiveState,
  saveRun,
  loadRun,
  filterHistory,
  compareRuns,
  importSeleniumHistory,
  summarizeRun,
};
