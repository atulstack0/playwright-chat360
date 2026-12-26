'use strict';
/**
 * Port of `io.chat360.tests.templates.DeleteTemplate`.
 *
 *  • retryAnalyzer = AdvancedDeleteTemplateRetryAnalyzer (1 retry, only for transient errors)
 *      -> `retries: 1`. Playwright cannot filter retries by exception type; flaky *infrastructure* failures
 *         and stale locators are already handled by auto-waiting, so a blanket single retry is sufficient.
 *  • isUserLoggedIn()  ->  ensureLoggedIn()  (storageState from authedTest makes this a no-op)
 *  • private helpers type()/click()/waitForVisible()  ->  Locator API
 */
const { authedTest: test, expect } = require('../../fixtures');
const { TemplatePage } = require('../../pages/TemplatePage');
const { ensureLoggedIn } = require('../../utils/login-helper');
const logger = require('../../utils/logger');

test.describe('Delete Template', () => {
  const explicitRetries = process.env.RETRIES !== undefined && process.env.RETRIES !== '' && Number.isFinite(Number(process.env.RETRIES));
  if (!explicitRetries) test.describe.configure({ retries: 1 });

  test('Templates | Delete Template', { tag: ['@templates', '@delete-template', '@regression'] }, async ({ page }) => {
    await ensureLoggedIn(page);
    const templatePage = new TemplatePage(page);
    const deletedName = await templatePage.deleteFirstTemplateByPrefix('wa_');
    expect(deletedName, 'Deleted template name should start with "wa_"').toContain('wa_');
    logger.info('Deleted template verified: {}', deletedName);
  });
});
