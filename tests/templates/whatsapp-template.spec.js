'use strict';
/**
 * Port of `io.chat360.tests.templates.WhatsappTemplate`.
 *
 *  • 10 near-identical @Test methods (+ dependsOnMethods="login")  ->  ONE data-driven loop (data/templates.data.js)
 *  • logTemplateFlow()                                             ->  runTemplateFlow()
 *
 * PERFORMANCE: Selenium ran the 10 creations one after another in a single browser (each waits up to a minute
 * for Meta approval). The creations are independent once logged in, so they use `authedTest`: the login happens
 * once per worker and the scenarios are spread across workers (`--workers=N`).
 * `dependsOnMethods="login"` is preserved semantically: if the (worker-level) login fails, every scenario fails.
 */
const { test, authedTest, expect } = require('../../fixtures');
const { LoginPage } = require('../../pages/LoginPage');
const { TemplatePage } = require('../../pages/TemplatePage');
const { templateScenarios } = require('../../data/templates.data');
const { FrameworkConstants } = require('../../config/constants');
const { getBaseUrl, getCurrentEnvironment } = require('../../config/environment');
const { formatDuration } = require('../../utils/helpers');
const logger = require('../../utils/logger');

test.describe('Templates', () => {
  // ── Templates | Login ─────────────────────────────────────────────────────
  test('Templates | Login', { tag: ['@templates', '@smoke', '@regression'] }, async ({ page }) => {
    logger.enter('login');
    const start = Date.now();
    const environment = getCurrentEnvironment();
    const baseUrl = getBaseUrl();

    logger.logStructured('INFO', 'Test Parameters', 'Test Email', FrameworkConstants.LOGIN_EMAIL, 'Environment', environment, 'Base URL', baseUrl);

    const loginPage = new LoginPage(page);
    await loginPage.open();
    logger.info('Navigated to: {}', page.url());

    await loginPage.login(FrameworkConstants.LOGIN_EMAIL, FrameworkConstants.LOGIN_PASSWORD);

    // Selenium replaced Thread.sleep(5000) with a FluentWait on "URL no longer contains login" and only
    // warned on timeout. Here that is a real assertion – a templates suite that cannot log in is a failure.
    await expect(page, 'Login transition: URL should leave /login').not.toHaveURL(/login/);
    logger.info('Login successful (URL changed) in {}', formatDuration(Date.now() - start));
    logger.exit('login');
  });

  // ── Template creation matrix ──────────────────────────────────────────────
  authedTest.describe('Create templates', () => {
    const explicitRetries = process.env.RETRIES !== undefined && process.env.RETRIES !== '' && Number.isFinite(Number(process.env.RETRIES));
    if (!explicitRetries) authedTest.describe.configure({ retries: 1 }); // approval polling + Meta latency makes these the flakiest flows

    for (const scenario of templateScenarios) {
      const tags = ['@templates', '@regression', ...(scenario.smoke ? ['@smoke'] : [])];

      authedTest(scenario.name, { tag: tags }, async ({ page }) => {
        await runTemplateFlow(page, scenario);
      });
    }
  });
});

/** WhatsappTemplate.logTemplateFlow – navigate, create, verify in list, wait for approval. */
async function runTemplateFlow(page, { method, category, type }) {
  logger.enter(method);
  const start = Date.now();
  const templatePage = new TemplatePage(page);

  logger.logStructured('INFO', 'Test Parameters', 'Template Category', category, 'Template Type', type, 'Environment', getCurrentEnvironment());

  await test.step('Navigate to template section', () => templatePage.navigateToTemplateSection());
  await test.step(`Create ${category} ${type} template`, () => templatePage.createTemplate(category, type));
  await test.step('Verify template creation', () => templatePage.verifyTemplateCreation());
  await test.step('Wait for template approval', () => templatePage.templateApproval());

  logger.info('========== COMPLETED TEST: {} in {} ==========', method, formatDuration(Date.now() - start));
  logger.exit(method);
}
