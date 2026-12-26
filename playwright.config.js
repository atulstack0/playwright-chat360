// @ts-check
'use strict';
/**
 * Playwright configuration – replaces pom.xml (surefire profiles), testng.xml suites, config.properties
 * browser settings, DriverFactory, ExtentReports wiring and the parallel="tests" thread-count settings.
 *
 * Runtime switches (env vars / .env):  ENV, BROWSER, HEADLESS, WORKERS, RETRIES, LOG_LEVEL, CI
 * See `.env.example`.
 */
const { defineConfig, devices } = require('@playwright/test');
require('dotenv').config({ path: require('path').resolve(__dirname, '.env') });

// Framework self-test: point everything at the local mock server (tests/_selftest) – no network / credentials needed.
const SELFTEST = process.env.SELFTEST === 'true';
const SELFTEST_PORT = Number(process.env.SELFTEST_PORT || 47831);
if (SELFTEST) {
  process.env.CHAT360_URL = `http://127.0.0.1:${SELFTEST_PORT}`;
  process.env.CHAT360_ATAC_EMAIL = 'qa@example.com';
  process.env.CHAT360_ATAC_PASSWORD = 'secret';
  process.env.SLACK_NOTIFICATION_ENABLED = 'false';
  process.env.DISABLE_REALTIME_REPORT = 'false';
}

const { getBaseUrl, getCurrentEnvironment } = require('./config/environment');
const { TIMEOUTS } = require('./config/constants');

const isCI = !!process.env.CI;
const VIEWPORT = { width: 1920, height: 1080 }; // --window-size=1920,1080

/** HEADLESS=true|false overrides; default: headless on CI, headed locally (same as BaseTest.getChromeOptions). */
const headless =
  process.env.HEADLESS !== undefined && process.env.HEADLESS !== ''
    ? process.env.HEADLESS.trim().toLowerCase() === 'true'
    : isCI;

/** Chrome flags carried over from BaseTest.getChromeOptions() (only the ones that still make sense). */
const CHROMIUM_ARGS = [
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--disable-notifications',
  '--disable-infobars',
  '--disable-extensions',
  '--disable-gpu',
  '--force-device-scale-factor=1',
  '--disable-features=PasswordManagerEnabled',
  '--disable-save-password-bubble',
];

/** Selenium's `browser` TestNG parameter (Chrome | Firefox | Edge) -> Playwright projects. */
const ALL_PROJECTS = {
  chrome: {
    name: 'chrome',
    use: {
      ...devices['Desktop Chrome'],
      viewport: VIEWPORT,
      channel: process.env.BROWSER_CHANNEL || undefined, // BROWSER_CHANNEL=chrome to use the installed Google Chrome
      launchOptions: { args: CHROMIUM_ARGS },
    },
  },
  firefox: {
    name: 'firefox',
    use: { ...devices['Desktop Firefox'], viewport: VIEWPORT },
  },
  edge: {
    name: 'edge',
    use: { ...devices['Desktop Edge'], channel: 'msedge', viewport: VIEWPORT, launchOptions: { args: CHROMIUM_ARGS } },
  },
};

/**
 * Optional execution profile (PROFILE=regression | regression-all | smoke).
 * Keeps the default `chrome` project free of duplicate runs while allowing
 * cross-platform tag filtering without shell-quoting issues on Windows/CI.
 */
const PROFILE = String(process.env.PROFILE || '').trim().toLowerCase();
const PROFILES = {
  regression: {
    grep: /@regression/,
    grepInvert: /@utility|@whatsapp|@manual|@moengage/,
    workers: 5, // avoids Meta / Chat360 API contention across template & campaign suites
    retries: 2,
  },
  'regression-all': {
    grep: /@regression/,
    grepInvert: /@utility|@whatsapp|@manual/,
    workers: 5,
    retries: 2,
  },
  smoke: {
    grep: /@smoke/,
    grepInvert: /@utility|@whatsapp|@manual/,
    workers: 2,
    retries: 2,
  },
};
const activeProfile = PROFILES[PROFILE] || {};

const requested = String(process.env.BROWSER || 'chrome').toLowerCase();
const projects =
  requested === 'all'
    ? Object.values(ALL_PROJECTS)
    : [ALL_PROJECTS[requested === 'chromium' ? 'chrome' : requested] || ALL_PROJECTS.chrome];

module.exports = defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  testIgnore: SELFTEST ? undefined : '**/_selftest/**', // self-test only runs on demand (npm run test:selftest)
  outputDir: './test-results',
  grep: activeProfile.grep,
  grepInvert: activeProfile.grepInvert,

  // Starts the mock Chat360 server for the self-test (Playwright waits for the port before running tests)
  webServer: SELFTEST
    ? { command: 'node tests/_selftest/mock-server.js', port: SELFTEST_PORT, reuseExistingServer: !isCI, timeout: 15_000 }
    : undefined,

  // ── Timeouts ───────────────────────────────────────────────────────────────
  timeout: TIMEOUTS.TEST_TIMEOUT, // long end-to-end flows (template approval, campaign launch …)
  expect: { timeout: TIMEOUTS.EXPLICIT_WAIT }, // explicit wait = 20 s

  // ── Parallelism (performance) ──────────────────────────────────────────────
  // Every spec file runs in its own worker; independent tests inside a file run in parallel too.
  // Chained flows opt out with test.describe.configure({ mode: 'serial' }) (= dependsOnMethods).
  fullyParallel: true,
  workers:
    process.env.WORKERS && Number.isFinite(Number(process.env.WORKERS)) && Number(process.env.WORKERS) > 0
      ? Number(process.env.WORKERS)
      : activeProfile.workers ?? (isCI ? 4 : undefined),
  forbidOnly: isCI,

  // ── Retries (RetryAnalyzer.MAX_RETRY_COUNT = 2) ────────────────────────────
  retries:
    process.env.RETRIES !== undefined && process.env.RETRIES !== '' && Number.isFinite(Number(process.env.RETRIES))
      ? Number(process.env.RETRIES)
      : activeProfile.retries ?? 2,

  // ── Reporting (ExtentReports / TestNG XML / Slack / Real-Time Dashboard) ──
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['junit', { outputFile: 'test-results/junit.xml' }],
    ['json', { outputFile: 'test-results/results.json' }],
    ['./reporters/realtime-reporter.js'],
    ['./reporters/slack-reporter.js'],
  ],

  // ── Shared browser/context options ─────────────────────────────────────────
  use: {
    baseURL: getBaseUrl(),
    headless,
    viewport: VIEWPORT,
    ignoreHTTPSErrors: true,
    actionTimeout: TIMEOUTS.IMPLICIT_WAIT, // implicit wait = 20 s
    navigationTimeout: TIMEOUTS.EXTRA_LONG_WAIT,

    // Debugging artefacts – replace ScreenshotHelper + manual log digging
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    trace: 'retain-on-failure', // `npx playwright show-trace test-results/<test>/trace.zip`
  },

  projects,

  metadata: { environment: getCurrentEnvironment(), baseUrl: getBaseUrl(), profile: PROFILE || 'default' },
});
