'use strict';
/**
 * Test fixtures – the replacement for `io.chat360.base.BaseTest` (+ DriverFactory, RetryAnalyzer hooks,
 * ScreenshotHelper and the ExtentReports listeners).
 *
 * ┌───────────────────────────── TestNG / Selenium ─────────────┬──────────────────────── Playwright ───────────────────────┐
 * │ @BeforeClass  setupDriver(browser)  / driver.get(baseUrl)   │ built-in `browser`/`context`/`page` fixtures (per test)   │
 * │                                                             │   or `useSharedPage()` for classes whose tests chain      │
 * │ @BeforeMethod beforeMethod(Method)  -> "Started test: …"    │ auto fixture `_lifecycle` (logs start)                   │
 * │ @AfterMethod  afterMethod(result)   -> log + screenshot     │ auto fixture `_lifecycle` (logs result) + screenshot,    │
 * │                                                             │   trace and video attached by Playwright automatically   │
 * │ @AfterClass   driver.quit()                                 │ fixtures close contexts automatically                    │
 * │ @AfterSuite   ExtentManager.flushReports()                  │ HTML / JSON / JUnit / Slack reporters (playwright.config)│
 * │ ThreadLocal<WebDriver>                                      │ worker isolation – nothing to synchronise                │
 * │ dependsOnMethods                                            │ test.describe.configure({ mode: 'serial' })              │
 * │ RetryAnalyzer (max 2)                                       │ `retries` in playwright.config.js                        │
 * │ Login once per class                                        │ `authedTest` – login once per *worker* (storageState)    │
 * └─────────────────────────────────────────────────────────────┴────────────────────────────────────────────────────────────┘
 */
const base = require('@playwright/test');
const { performValidLogin } = require('../utils/login-helper');
const { TestContext } = require('../utils/test-context');
const { getBaseUrl, getCurrentEnvironment } = require('../config/environment');
const { TIMEOUTS } = require('../config/constants');
const { formatDuration } = require('../utils/helpers');
const logger = require('../utils/logger');

const DEFAULT_VIEWPORT = { width: 1920, height: 1080 };

// ─────────────────────────────────────────────────────────────────────────────
// Base test: lifecycle logging + TestContext
// ─────────────────────────────────────────────────────────────────────────────
const test = base.test.extend({
  /** BaseTest.beforeMethod / afterMethod – runs for every test automatically. */
  _lifecycle: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use, testInfo) => {
      logger.info('Started test: {}  [{}] retry#{}', testInfo.title, testInfo.project.name, testInfo.retry);
      testInfo.annotations.push({ type: 'environment', description: getCurrentEnvironment() });

      await use();

      const duration = formatDuration(testInfo.duration);
      if (testInfo.status === 'passed') {
        logger.info('Test Case Passed: {}', testInfo.title);
      } else if (testInfo.status === 'skipped') {
        logger.warn('Test Case Skipped: {}', testInfo.title);
      } else {
        logger.error('Test Case Failed: {} ({})', testInfo.title, testInfo.status);
        if (testInfo.error) logger.error('Test Error: {}', testInfo.error.message);
      }
      logger.info('Test Duration: {}', duration);
    },
    { auto: true },
  ],

  /** TestContextManager.getContext() – one fresh context per test. */
  // eslint-disable-next-line no-empty-pattern
  testContext: async ({}, use) => {
    await use(new TestContext());
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Authenticated test: log in ONCE per worker, reuse the session for every test
// ─────────────────────────────────────────────────────────────────────────────
const authedTest = test.extend({
  workerStorageState: [
    async ({ browser }, use, workerInfo) => {
      const projectUse = workerInfo.project.use || {};
      const context = await browser.newContext({
        viewport: projectUse.viewport || DEFAULT_VIEWPORT,
        baseURL: projectUse.baseURL || getBaseUrl(),
        ignoreHTTPSErrors: projectUse.ignoreHTTPSErrors ?? true,
        userAgent: projectUse.userAgent,
        locale: projectUse.locale,
        timezoneId: projectUse.timezoneId,
        deviceScaleFactor: projectUse.deviceScaleFactor,
        extraHTTPHeaders: projectUse.extraHTTPHeaders,
      });
      context.setDefaultTimeout(projectUse.actionTimeout || TIMEOUTS.IMPLICIT_WAIT);
      context.setDefaultNavigationTimeout(projectUse.navigationTimeout || TIMEOUTS.EXTRA_LONG_WAIT);
      const page = await context.newPage();
      let state;
      try {
        await performValidLogin(page);
        state = await context.storageState();
      } catch (error) {
        const fs = require('fs');
        const path = require('path');
        const outDir = path.resolve(workerInfo.project.outputDir || 'test-results');
        fs.mkdirSync(outDir, { recursive: true });
        const shot = path.join(outDir, `worker-login-failure-w${workerInfo.workerIndex}.png`);
        await page.screenshot({ path: shot, fullPage: true }).catch(() => {});
        logger.error('Worker {} login failed on URL {}; screenshot saved to {}', workerInfo.workerIndex, page.url(), shot);
        throw error;
      } finally {
        await context.close();
      }
      await use(state);
    },
    { scope: 'worker' },
  ],

  // Override Playwright's built-in `storageState` option so the stock `page` fixture starts authenticated
  storageState: async ({ workerStorageState }, use) => {
    await use(workerStorageState);
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Shared browser session for "chained" suites (TestNG @BeforeClass driver + dependsOnMethods)
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Creates ONE browser context/page for every test in the enclosing describe block
 * (exactly what BaseTest.@BeforeClass did) and adds the diagnostics Selenium's @AfterMethod provided:
 *   – per-test Playwright trace chunk (attached to the report on failure)
 *   – screenshot of every open tab on failure
 *
 * Combine with `test.describe.configure({ mode: 'serial' })` to reproduce `dependsOnMethods`
 * (a failing test skips the remaining ones, retries re-run the whole chain).
 *
 *    test.describe.configure({ mode: 'serial' });
 *    const session = useSharedPage();
 *    test('step 1', async () => { await session.page.goto(...) });
 *
 * Note: read `session.page` lazily inside tests/hooks – it is created in beforeAll.
 *
 * @param {{contextOptions?: import('@playwright/test').BrowserContextOptions, tracing?: boolean}} [options]
 */
function useSharedPage({ contextOptions = {}, tracing = true } = {}) {
  const session = {
    context: null,
    page: null,
    /** Opens another tab in the same context (window.open / switchTo().newWindow equivalent). */
    async openNewTab({ activate = true } = {}) {
      const tab = await session.context.newPage();
      if (activate) session.page = tab;
      return tab;
    },
    /** driver.switchTo().window(handle) */
    async switchTo(page) {
      session.page = page;
      await page.bringToFront();
      return page;
    },
    get tabs() {
      return session.context ? session.context.pages() : [];
    },
  };

  test.beforeAll(async ({ browser }, testInfo) => {
    const use = testInfo.project.use;
    session.context = await browser.newContext({
      viewport: use.viewport || DEFAULT_VIEWPORT,
      baseURL: use.baseURL,
      ignoreHTTPSErrors: use.ignoreHTTPSErrors ?? true,
      userAgent: use.userAgent,
      locale: use.locale,
      timezoneId: use.timezoneId,
      deviceScaleFactor: use.deviceScaleFactor,
      extraHTTPHeaders: use.extraHTTPHeaders,
      ...contextOptions,
    });
    session.context.setDefaultTimeout(use.actionTimeout || TIMEOUTS.IMPLICIT_WAIT);
    session.context.setDefaultNavigationTimeout(use.navigationTimeout || TIMEOUTS.EXTRA_LONG_WAIT);
    if (tracing) {
      // Playwright's project-level `trace` option auto-instruments contexts created via the `browser`
      // fixture. Only manage manual chunks when project-level tracing isn't already active, otherwise
      // teardown throws "Must start tracing before stopping".
      const projectTrace = use.trace;
      const autoTraced =
        typeof projectTrace === 'object' && projectTrace !== null
          ? projectTrace.mode !== 'off'
          : Boolean(projectTrace && projectTrace !== 'off');
      session._manualTracing = !autoTraced;
      if (session._manualTracing) {
        await session.context.tracing.start({ screenshots: true, snapshots: true, sources: true });
      }
    } else {
      session._manualTracing = false;
    }
    session.page = await session.context.newPage();
    logger.info('Shared browser session started for worker {}', testInfo.workerIndex);
  });

  test.beforeEach(async ({}, testInfo) => {
    if (session._manualTracing && session.context) await session.context.tracing.startChunk({ title: testInfo.title });
  });

  test.afterEach(async ({}, testInfo) => {
    if (!session.context) return;
    const failed = testInfo.status !== testInfo.expectedStatus && testInfo.status !== 'skipped';

    if (failed) {
      // ScreenshotHelper.captureScreenshot – every open tab
      const tabs = session.context.pages();
      for (let i = 0; i < tabs.length; i += 1) {
        try {
          const body = await tabs[i].screenshot({ fullPage: true });
          await testInfo.attach(`failure-tab-${i + 1}`, { body, contentType: 'image/png' });
          logger.info('Screenshot captured for failed test: {} (tab {})', testInfo.title, i + 1);
        } catch (error) {
          logger.warn('Failed to capture screenshot: {}', error.message);
        }
      }
    }

    if (session._manualTracing) {
      if (failed) {
        const tracePath = testInfo.outputPath('trace.zip');
        await session.context.tracing.stopChunk({ path: tracePath }).catch(() => {});
        await testInfo.attach('trace', { path: tracePath, contentType: 'application/zip' }).catch(() => {});
      } else {
        await session.context.tracing.stopChunk().catch(() => {});
      }
    }
  });

  test.afterAll(async () => {
    if (session.context) {
      if (session._manualTracing) await session.context.tracing.stop().catch(() => {});
      await session.context.close().catch(() => {});
      session.context = null;
      session.page = null;
    }
  });

  return session;
}

module.exports = { test, authedTest, expect: base.expect, useSharedPage, DEFAULT_VIEWPORT };
