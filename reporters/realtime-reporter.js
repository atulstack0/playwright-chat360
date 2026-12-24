'use strict';
/**
 * Real-Time Playwright Custom Reporter
 * Replaces TestNG `suiteListener` + `CustomTestNGReporter` + `ExtentLogger` + `ExtentManager`.
 *
 * Responsibilities:
 *  • Tracks full Playwright execution lifecycle in real time:
 *    queued → running → retrying → passed | failed | flaky | skipped | blocked
 *  • Computes accurate live rollups for Overall Summary, Suites, Environments, and Browsers
 *  • Captures failure diagnostics (error, stack, expected vs actual, assertion snippet,
 *    screenshots, videos, traces, console/network errors) — strictly sanitized via sanitizer.js
 *  • Persists atomically to test-output/reporting/ (live-state.json, runs/<runId>.json, history.json)
 *    so dashboard refresh, restart, and historical comparisons work even when server was offline
 *  • Pushes live events over HTTP POST to dashboard/server.js (non-blocking, order-preserving queue)
 */
const http = require('http');
const https = require('https');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { getCurrentEnvironment, getBaseUrl } = require('../config/environment');
const { redactString, sanitizeUrl, stripAnsi } = require('./sanitizer');
const { saveLiveState, saveRun } = require('./history-store');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const ALLOWED_ARTIFACT_ROOTS = [
  path.resolve(PROJECT_ROOT, 'test-results'),
  path.resolve(PROJECT_ROOT, 'playwright-report'),
  path.resolve(PROJECT_ROOT, 'test-output', 'reporting', 'artifacts'),
];

function getPlaywrightVersion() {
  try {
    return require('@playwright/test/package.json').version || 'unknown';
  } catch (_) {
    return 'unknown';
  }
}

function getDashboardUrl() {
  if (process.env.DASHBOARD_URL) return process.env.DASHBOARD_URL.replace(/\/+$/, '');
  const port = Number(process.env.DASHBOARD_PORT || 4360);
  return `http://127.0.0.1:${port}`;
}

function toSafeRelativeArtifactPath(absPath) {
  if (!absPath || typeof absPath !== 'string') return null;
  const resolved = path.resolve(absPath);
  for (const root of ALLOWED_ARTIFACT_ROOTS) {
    if (resolved === root || resolved.startsWith(root + path.sep)) {
      return path.relative(PROJECT_ROOT, resolved).split(path.sep).join('/');
    }
  }
  return null;
}

function formatSuiteName(filePath, titlePath) {
  const rel = path.relative(path.join(PROJECT_ROOT, 'tests'), filePath || '');
  const parts = rel.split(path.sep).filter(Boolean);
  if (parts.length > 1) {
    const folder = parts[0].replace(/^_/, '');
    if (folder.toLowerCase() === 'selftest') return 'SelfTest';
    if (folder.toLowerCase() === 'livechat') return 'LiveChat';
    if (folder.toLowerCase() === 'superadmin') return 'SuperAdmin';
    if (folder.toLowerCase() === 'moengage') return 'MoEngage';
    if (folder.toLowerCase() === 'whatsapp') return 'WhatsApp';
    if (folder.toLowerCase() === 'dlpl') return 'DLPL';
    return folder.charAt(0).toUpperCase() + folder.slice(1);
  }
  if (parts.length === 1) {
    const base = parts[0].replace(/\.spec\.(js|ts|mjs|cjs)$/i, '');
    return base.charAt(0).toUpperCase() + base.slice(1);
  }
  return (titlePath && titlePath[2]) || 'General';
}

function extractExpectedActual(message) {
  if (!message) return { expected: null, actual: null, assertion: null };
  const clean = stripAnsi(message);
  let expected = null;
  let actual = null;
  let assertion = null;

  const expectLine = clean.match(/(?:expect\([^)]*\)\.[a-zA-Z0-9_]+\([^)]*\)|expect\s+locator[^\n]+)/);
  if (expectLine) assertion = expectLine[0].trim();

  const expMatch = clean.match(/Expected(?:\s+(?:string|value|pattern|substring|number|object))?:\s*(.+)/i);
  const actMatch = clean.match(/(?:Received|Actual)(?:\s+(?:string|value|number|object))?:\s*(.+)/i);
  if (expMatch) expected = redactString(expMatch[1].trim(), 500);
  if (actMatch) actual = redactString(actMatch[1].trim(), 500);

  // Also keep `actual` helpful when locator wasn't found (e.g. "Error: element(s) not found")
  if (!actual && /Error:\s*element\(s\)\s*not found/i.test(clean)) {
    actual = 'element(s) not found';
  }
  return { expected, actual, assertion: assertion ? redactString(assertion, 300) : null };
}

function extractConsoleAndNetworkErrors(lines) {
  const consoleErrors = [];
  const networkErrors = [];
  for (const raw of lines) {
    const line = redactString(stripAnsi(raw), 500).trim();
    if (!line) continue;
    if (/\b(console\.error|pageerror|uncaught|typeerror|referenceerror|syntaxerror|error:)\b/i.test(line)) {
      if (consoleErrors.length < 30 && !consoleErrors.includes(line)) consoleErrors.push(line);
    }
    if (/\b(net::ERR_|Failed to load resource|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|HTTP\s+[45]\d\d|status\s+[45]\d\d|\b[45]\d\d\s+(?:Bad Request|Unauthorized|Forbidden|Not Found|Internal Server Error|Bad Gateway|Service Unavailable))\b/i.test(line)) {
      if (networkErrors.length < 30 && !networkErrors.includes(line)) networkErrors.push(line);
    }
  }
  return { consoleErrors, networkErrors };
}

function isBlockedSkip(test, result) {
  const haystack = [
    test.title || '',
    ...(test.annotations || []).map((a) => `${a.type || ''} ${a.description || ''}`),
    ...(result.annotations || []).map((a) => `${a.type || ''} ${a.description || ''}`),
  ].join(' ');
  return /\b(blocked|captcha|recaptcha|qr\s*scan|unavailable|missing\s+data|external\s+dependency)\b/i.test(haystack);
}

class RealtimeReporter {
  constructor() {
    this.dashboardUrl = getDashboardUrl();
    this.runId = '';
    this.state = null;
    this.testMap = new Map();
    this.eventQueue = Promise.resolve();
    this.pendingEvents = 0;
    this.serverReachable = true;
    this.lastFailureCheck = 0;
    this.stdoutDebounce = null;
    this.pwVersion = getPlaywrightVersion();
  }

  printsToStdio() {
    return false;
  }

  _buildRunId() {
    const now = new Date();
    const p = (n, l = 2) => String(n).padStart(l, '0');
    const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
    const short = crypto.randomBytes(3).toString('hex');
    return `pw-${stamp}-${short}`;
  }

  _pushEvent(type, payload) {
    if (process.env.DISABLE_REALTIME_REPORT === 'true') return;
    const isCritical = type === 'run:begin' || type === 'run:end' || type === 'test:end' || type === 'test:begin';
    // Only back off noisy log events when server appears offline — never drop lifecycle transitions
    if (!isCritical && !this.serverReachable && Date.now() - this.lastFailureCheck < 5000) {
      return;
    }
    if (this.pendingEvents > 200 && type === 'log') return;

    const body = JSON.stringify({ type, runId: this.runId, timestamp: Date.now(), payload });
    const timeoutMs = type === 'run:end' || type === 'run:begin' ? 5000 : 2500;
    this.pendingEvents += 1;

    this.eventQueue = this.eventQueue
      .then(() => this._sendHttp(body, timeoutMs))
      .catch(() => {
        /* swallow network errors silently */
      })
      .finally(() => {
        this.pendingEvents = Math.max(0, this.pendingEvents - 1);
      });
  }

  _sendHttp(body, timeoutMs = 2500) {
    return new Promise((resolve) => {
      try {
        const url = new URL(`${this.dashboardUrl}/api/events`);
        const transport = url.protocol === 'https:' ? https : http;
        const req = transport.request(
          {
            hostname: url.hostname,
            port: url.port || (url.protocol === 'https:' ? 443 : 80),
            path: url.pathname,
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(body),
            },
            timeout: timeoutMs,
          },
          (res) => {
            res.resume();
            this.serverReachable = true;
            resolve();
          },
        );
        req.on('timeout', () => {
          req.destroy();
          this.serverReachable = false;
          this.lastFailureCheck = Date.now();
          resolve();
        });
        req.on('error', () => {
          this.serverReachable = false;
          this.lastFailureCheck = Date.now();
          resolve();
        });
        req.write(body);
        req.end();
      } catch (_) {
        this.serverReachable = false;
        this.lastFailureCheck = Date.now();
        resolve();
      }
    });
  }

  _recomputeSummaries() {
    const tests = [...this.testMap.values()];
    const total = tests.length;
    let passed = 0;
    let failed = 0;
    let running = 0;
    let queued = 0;
    let retrying = 0;
    let skipped = 0;
    let flaky = 0;
    let blocked = 0;
    let retried = 0;
    let totalRetries = 0;

    const suites = {};
    const environments = {};
    const browsersSummary = {};

    for (const t of tests) {
      if (t.maxRetrySeen > 0 || t.retry > 0) {
        retried += 1;
        totalRetries += t.maxRetrySeen || t.retry || 0;
      }

      switch (t.status) {
        case 'passed': passed += 1; break;
        case 'flaky': flaky += 1; break;
        case 'failed': failed += 1; break;
        case 'running': running += 1; break;
        case 'retrying': retrying += 1; break;
        case 'skipped': skipped += 1; break;
        case 'blocked': blocked += 1; break;
        default: queued += 1; break;
      }

      // Suite bucket
      if (!suites[t.suite]) {
        suites[t.suite] = {
          name: t.suite,
          total: 0,
          passed: 0,
          failed: 0,
          running: 0,
          pending: 0,
          skipped: 0,
          flaky: 0,
          blocked: 0,
          retrying: 0,
          startTime: null,
          endTime: null,
          duration: 0,
          status: 'not_started',
          passPercentage: 0,
        };
      }
      const s = suites[t.suite];
      s.total += 1;
      if (t.status === 'passed') s.passed += 1;
      else if (t.status === 'flaky') { s.flaky += 1; s.passed += 1; }
      else if (t.status === 'failed') s.failed += 1;
      else if (t.status === 'running') s.running += 1;
      else if (t.status === 'retrying') { s.retrying += 1; s.running += 1; }
      else if (t.status === 'skipped') s.skipped += 1;
      else if (t.status === 'blocked') { s.blocked += 1; s.skipped += 1; }
      else s.pending += 1;

      if (t.startTime && (!s.startTime || t.startTime < s.startTime)) s.startTime = t.startTime;
      if (t.endTime && (!s.endTime || t.endTime > s.endTime)) s.endTime = t.endTime;
      s.duration += t.duration || 0;

      // Environment bucket
      const envKey = t.environment || 'unknown';
      if (!environments[envKey]) {
        environments[envKey] = {
          name: envKey,
          baseUrl: this.state.baseUrl,
          total: 0,
          passed: 0,
          failed: 0,
          running: 0,
          skipped: 0,
          duration: 0,
          lastExecutionTime: this.state.startTime,
          status: 'running',
          passPercentage: 0,
        };
      }
      const ev = environments[envKey];
      ev.total += 1;
      if (t.status === 'passed' || t.status === 'flaky') ev.passed += 1;
      else if (t.status === 'failed') ev.failed += 1;
      else if (t.status === 'running' || t.status === 'retrying') ev.running += 1;
      else if (t.status === 'skipped' || t.status === 'blocked') ev.skipped += 1;
      ev.duration += t.duration || 0;
      if (t.endTime && t.endTime > ev.lastExecutionTime) ev.lastExecutionTime = t.endTime;

      // Browser bucket
      const brKey = t.browser || 'chrome';
      if (!browsersSummary[brKey]) {
        browsersSummary[brKey] = {
          name: brKey,
          version: t.browserVersion || `Playwright ${this.pwVersion}`,
          total: 0,
          passed: 0,
          failed: 0,
          running: 0,
          skipped: 0,
          duration: 0,
          passPercentage: 0,
        };
      }
      const br = browsersSummary[brKey];
      br.total += 1;
      if (t.status === 'passed' || t.status === 'flaky') br.passed += 1;
      else if (t.status === 'failed') br.failed += 1;
      else if (t.status === 'running' || t.status === 'retrying') br.running += 1;
      else if (t.status === 'skipped' || t.status === 'blocked') br.skipped += 1;
      br.duration += t.duration || 0;
    }

    // Pass percentages strictly computed from executed finished tests (passed + flaky + failed)
    const executed = passed + flaky + failed;
    const completed = executed + skipped + blocked;
    const passPercentage = executed > 0 ? Number((((passed + flaky) / executed) * 100).toFixed(2)) : 0;
    const progressPercentage = total > 0 ? Number(((completed / total) * 100).toFixed(1)) : 0;

    for (const s of Object.values(suites)) {
      const sExec = s.passed + s.failed;
      s.passPercentage = sExec > 0 ? Number(((s.passed / sExec) * 100).toFixed(2)) : 0;
      if (s.running > 0) s.status = 'running';
      else if (s.pending === s.total) s.status = 'not_started';
      else if (s.pending > 0) s.status = 'running';
      else if (s.failed > 0) s.status = 'failed';
      else if (s.passed > 0) s.status = 'passed';
      else s.status = 'skipped';
    }

    for (const ev of Object.values(environments)) {
      const eExec = ev.passed + ev.failed;
      ev.passPercentage = eExec > 0 ? Number(((ev.passed / eExec) * 100).toFixed(2)) : 0;
      if (ev.running > 0) ev.status = 'running';
      else if (ev.failed > 0) ev.status = 'failed';
      else if (ev.passed > 0) ev.status = 'passed';
      else ev.status = 'skipped';
    }

    for (const br of Object.values(browsersSummary)) {
      const bExec = br.passed + br.failed;
      br.passPercentage = bExec > 0 ? Number(((br.passed / bExec) * 100).toFixed(2)) : 0;
    }

    this.state.summary = {
      total,
      passed,
      failed,
      running,
      pending: queued,
      queued,
      retrying,
      skipped,
      retried,
      totalRetries,
      flaky,
      blocked,
      executed,
      completed,
      passPercentage,
      progressPercentage,
    };
    this.state.suites = suites;
    this.state.environments = environments;
    this.state.browsersSummary = browsersSummary;
    this.state.tests = tests;
    this.state.duration = (this.state.endTime || Date.now()) - this.state.startTime;
    this.state.lastUpdated = Date.now();
  }

  _persist(includeHistory = false) {
    try {
      saveLiveState(this.state);
      if (includeHistory) {
        saveRun(this.state);
      }
    } catch (_) {
      /* never fail test run due to reporting IO error */
    }
  }

  onBegin(config, suite) {
    this.runId = this._buildRunId();
    const env = config.metadata?.environment || getCurrentEnvironment();
    const baseUrl = sanitizeUrl(config.metadata?.baseUrl || getBaseUrl());
    const profile = config.metadata?.profile || process.env.PROFILE || 'default';
    const buildNumber = process.env.GITHUB_RUN_ID || process.env.BUILD_NUMBER || process.env.BUILD_URL || null;
    const trigger = process.env.CI ? 'ci' : 'local';
    const projectNames = (config.projects || []).map((p) => p.name);
    const startTime = Date.now();

    this.testMap.clear();
    for (const test of suite.allTests()) {
      const titlePath = test.titlePath();
      const projectName = titlePath[1] || projectNames[0] || 'chrome';
      const relFile = path.relative(PROJECT_ROOT, test.location?.file || '').split(path.sep).join('/');
      const suiteName = formatSuiteName(test.location?.file || '', titlePath);
      const cleanTitle = (titlePath.length > 3 ? titlePath.slice(3) : titlePath.slice(2)).join(' › ') || test.title;
      const tags = (test.tags || []).map((t) => String(t));

      this.testMap.set(test.id, {
        id: test.id,
        title: cleanTitle,
        shortTitle: test.title,
        tags,
        file: relFile,
        line: test.location?.line || 0,
        suite: suiteName,
        environment: env,
        browser: projectName,
        browserVersion: `Playwright ${this.pwVersion}`,
        status: 'queued',
        playwrightStatus: 'pending',
        startTime: null,
        endTime: null,
        duration: 0,
        retry: 0,
        maxRetrySeen: 0,
        maxRetries: test.retries ?? config.retries ?? 0,
        workerIndex: null,
        error: null,
        attempts: [],
        attachments: [],
        logs: [],
        consoleErrors: [],
        networkErrors: [],
      });
    }

    const suiteNames = [...new Set([...this.testMap.values()].map((t) => t.suite))];
    this.state = {
      runId: this.runId,
      source: 'playwright',
      status: 'running',
      environment: env,
      baseUrl,
      profile,
      suiteLabel: suiteNames.length === 1 ? suiteNames[0] : (profile !== 'default' ? profile : 'All Suites'),
      browsers: projectNames,
      workers: config.workers || 1,
      retries: config.retries || 0,
      playwrightVersion: this.pwVersion,
      trigger,
      buildNumber: buildNumber ? redactString(buildNumber, 120) : null,
      startTime,
      endTime: null,
      duration: 0,
      lastUpdated: startTime,
      summary: {},
      suites: {},
      environments: {},
      browsersSummary: {},
      tests: [],
      logs: [
        {
          timestamp: startTime,
          level: 'info',
          message: `Run ${this.runId} started — env=${env}, profile=${profile}, browsers=${projectNames.join(', ')}, total=${this.testMap.size} tests`,
        },
      ],
      errors: [],
    };

    this._recomputeSummaries();
    this._persist(true);
    this._pushEvent('run:begin', this.state);
  }

  onTestBegin(test, result) {
    if (!this.state) return;
    const entry = this.testMap.get(test.id);
    if (!entry) return;

    const now = Date.now();
    entry.startTime = entry.startTime || now;
    entry.attemptStartTime = now;
    entry.retry = result.retry || 0;
    entry.maxRetrySeen = Math.max(entry.maxRetrySeen || 0, entry.retry);
    entry.workerIndex = result.workerIndex;
    entry.status = entry.retry > 0 ? 'retrying' : 'running';
    entry.playwrightStatus = 'running';

    this.state.logs.push({
      timestamp: now,
      level: entry.retry > 0 ? 'warn' : 'info',
      message: `${entry.retry > 0 ? `RETRY #${entry.retry}` : 'START'} [${entry.browser}] ${entry.suite} › ${entry.title}`,
      testId: entry.id,
    });
    if (this.state.logs.length > 500) this.state.logs = this.state.logs.slice(-500);

    this._recomputeSummaries();
    this._persist(false);
    this._pushEvent('test:begin', {
      test: entry,
      summary: this.state.summary,
      suites: this.state.suites,
      environments: this.state.environments,
      browsersSummary: this.state.browsersSummary,
      duration: this.state.duration,
      log: this.state.logs[this.state.logs.length - 1],
    });
  }

  onStdOut(chunk, test) {
    this._captureOutput(chunk, test, 'info');
  }

  onStdErr(chunk, test) {
    this._captureOutput(chunk, test, 'error');
  }

  _captureOutput(chunk, test, level) {
    if (!this.state || !chunk) return;
    const text = redactString(stripAnsi(chunk.toString()), 2000).trim();
    if (!text) return;

    if (test && this.testMap.has(test.id)) {
      const entry = this.testMap.get(test.id);
      entry.logs.push({ timestamp: Date.now(), level, message: text });
      if (entry.logs.length > 100) entry.logs = entry.logs.slice(-100);
    }

    const logEntry = {
      timestamp: Date.now(),
      level,
      message: text.slice(0, 600),
      testId: test?.id || null,
    };
    this.state.logs.push(logEntry);
    if (this.state.logs.length > 500) this.state.logs = this.state.logs.slice(-500);

    this._pushEvent('log', { log: logEntry });
  }

  onTestEnd(test, result) {
    if (!this.state) return;
    const entry = this.testMap.get(test.id);
    if (!entry) return;

    const now = Date.now();
    entry.endTime = now;
    entry.duration = result.duration || (now - (entry.attemptStartTime || entry.startTime || now));
    entry.retry = result.retry || 0;
    entry.maxRetrySeen = Math.max(entry.maxRetrySeen || 0, entry.retry);
    entry.playwrightStatus = result.status;

    // Collect browser-version annotation if reported by a test/fixture
    const bvAnn = [...(test.annotations || []), ...(result.annotations || [])].find((a) => a.type === 'browser-version');
    if (bvAnn && bvAnn.description) {
      entry.browserVersion = redactString(bvAnn.description, 60);
    }

    // Archive artifacts immutably under test-output/reporting/artifacts/<runId>/ so later runs never erase them
    const attachments = [];
    for (const att of result.attachments || []) {
      let rel = null;
      if (att.path && fs.existsSync(att.path)) {
        try {
          const safeTestKey = String(test.id || 'test').replace(/[^a-zA-Z0-9_-]/g, '').slice(-12);
          const safeName = `${safeTestKey}_r${result.retry || 0}_${path.basename(att.path).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
          const destDir = path.join(PROJECT_ROOT, 'test-output', 'reporting', 'artifacts', this.runId);
          fs.mkdirSync(destDir, { recursive: true });
          const destFile = path.join(destDir, safeName);
          fs.copyFileSync(att.path, destFile);
          rel = path.relative(PROJECT_ROOT, destFile).split(path.sep).join('/');
        } catch (_) {
          rel = toSafeRelativeArtifactPath(att.path);
        }
      }
      attachments.push({
        name: redactString(att.name || 'attachment', 100),
        contentType: att.contentType || 'application/octet-stream',
        path: rel,
      });
    }
    entry.attachments = attachments;

    // Extract stdout/stderr lines from result for error diagnostics
    const outputLines = [
      ...(result.stdout || []).map((c) => c.toString()),
      ...(result.stderr || []).map((c) => c.toString()),
      ...entry.logs.map((l) => l.message),
    ];
    const { consoleErrors, networkErrors } = extractConsoleAndNetworkErrors(outputLines);
    entry.consoleErrors = consoleErrors;
    entry.networkErrors = networkErrors;

    // Build sanitized error detail if present
    let errorDetail = null;
    if (result.error) {
      const rawMsg = stripAnsi(result.error.message || '');
      const rawStack = stripAnsi(result.error.stack || '');
      const parsed = extractExpectedActual(rawMsg);
      errorDetail = {
        message: redactString(rawMsg, 2000),
        shortMessage: redactString(rawMsg.split('\n')[0], 300),
        stack: redactString(rawStack, 6000),
        expected: parsed.expected,
        actual: parsed.actual,
        assertion: parsed.assertion,
        location: result.error.location
          ? {
              file: path.relative(PROJECT_ROOT, result.error.location.file || '').split(path.sep).join('/'),
              line: result.error.location.line,
              column: result.error.location.column,
            }
          : null,
        timestamp: now,
      };
    }

    // Determine accurate status
    const expectedOk = result.status === test.expectedStatus;
    const hasMoreRetries = !expectedOk && result.status !== 'skipped' && result.status !== 'interrupted' && result.retry < test.retries;

    if (result.status === 'skipped') {
      entry.status = isBlockedSkip(test, result) ? 'blocked' : 'skipped';
      entry.error = null;
    } else if (expectedOk) {
      entry.status = result.retry > 0 ? 'flaky' : 'passed';
      entry.error = errorDetail; // keeps warning if expectedStatus was fail
    } else if (hasMoreRetries) {
      entry.status = 'retrying';
      entry.error = errorDetail;
    } else {
      entry.status = 'failed';
      entry.error = errorDetail;
    }

    entry.attempts.push({
      retry: result.retry || 0,
      status: result.status,
      mappedStatus: entry.status,
      duration: entry.duration,
      timestamp: now,
      error: errorDetail ? errorDetail.shortMessage : null,
      attachments: attachments.filter((a) => a.path),
    });

    const lvl = entry.status === 'failed' ? 'error' : entry.status === 'flaky' || entry.status === 'retrying' ? 'warn' : 'info';
    this.state.logs.push({
      timestamp: now,
      level: lvl,
      message: `${entry.status.toUpperCase()} [${entry.browser}] ${entry.suite} › ${entry.title} (${(entry.duration / 1000).toFixed(2)}s)${errorDetail ? ` — ${errorDetail.shortMessage}` : ''}`,
      testId: entry.id,
    });
    if (this.state.logs.length > 500) this.state.logs = this.state.logs.slice(-500);

    this._recomputeSummaries();
    this._persist(false);
    this._pushEvent('test:end', {
      test: entry,
      statuses: [...this.testMap.values()].map((t) => [t.id, t.status, t.maxRetrySeen || t.retry || 0]),
      summary: this.state.summary,
      suites: this.state.suites,
      environments: this.state.environments,
      browsersSummary: this.state.browsersSummary,
      duration: this.state.duration,
      log: this.state.logs[this.state.logs.length - 1],
    });
  }

  onError(error) {
    if (!this.state) return;
    const msg = redactString(stripAnsi(error?.message || String(error)), 1500);
    const stack = redactString(stripAnsi(error?.stack || ''), 4000);
    const errObj = { timestamp: Date.now(), message: msg, stack };
    this.state.errors.push(errObj);
    this.state.logs.push({ timestamp: errObj.timestamp, level: 'error', message: `RUNTIME ERROR: ${msg.split('\n')[0]}` });
    this._pushEvent('run:error', { error: errObj, log: this.state.logs[this.state.logs.length - 1] });
  }

  async onEnd(result) {
    if (!this.state) return;
    const now = Date.now();

    // Finalize any interrupted tests that were still running/queued
    for (const t of this.testMap.values()) {
      if (t.status === 'running' || t.status === 'retrying') {
        t.status = result.status === 'interrupted' ? 'failed' : 'skipped';
        t.endTime = t.endTime || now;
        if (!t.error && result.status === 'interrupted') {
          t.error = { message: 'Test run was interrupted before completion.', shortMessage: 'Interrupted', stack: '', timestamp: now };
        }
      }
    }

    this.state.endTime = now;
    this.state.duration = now - this.state.startTime;
    this.state.status = result.status === 'passed' ? 'passed' : result.status === 'interrupted' ? 'interrupted' : 'failed';
    this.state.logs.push({
      timestamp: now,
      level: this.state.status === 'passed' ? 'info' : 'error',
      message: `Run ${this.runId} finished (${this.state.status}) in ${(this.state.duration / 1000).toFixed(1)}s`,
    });

    this._recomputeSummaries();
    this._persist(true);
    this._pushEvent('run:end', this.state);

    // Give the event queue up to 6s to flush run:end cleanly to the live dashboard server
    await Promise.race([
      this.eventQueue,
      new Promise((resolve) => setTimeout(resolve, 6000)),
    ]);

    // Ensure final artifact paths (trace/video written late by Playwright) stay saved
    try {
      const hasLateTrace = this.state.tests.some((t) =>
        (t.attachments || []).some((a) => a.path && fs.existsSync(path.join(PROJECT_ROOT, a.path))),
      );
      if (hasLateTrace) this._persist(true);
    } catch (_) {
      /* ignore */
    }
  }
}

module.exports = RealtimeReporter;
