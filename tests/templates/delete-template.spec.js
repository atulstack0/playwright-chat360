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
const { TIMEOUTS } = require('../../config/constants');
const logger = require('../../utils/logger');

test.describe('Delete Template', () => {
  test.describe.configure({ retries: 1 });

  test('Templates | Delete Template', { tag: ['@templates', '@delete-template', '@regression'] }, async ({ page }) => {
    await ensureLoggedIn(page);
    const templatePage = new TemplatePage(page);

    logger.info('Navigating to Campaign page');
    await templatePage.safeClick(await templatePage.waitForClickable("//a[@href='/campaign']"));

    logger.info('Clicking on the template button');
    const templatesTab = templatePage.el("(//span[normalize-space()='Templates'])[1]");
    await templatesTab.click();
    await templatePage.handleMarketingOverlay();

    // Selectors (Actions column moved from td[5] to td[8] after Journey/Custom Category/Max Price were added)
    const firstTemplateName = "//tbody[@role='rowgroup']//tr[1]//td[1]//span//div[@aria-haspopup='dialog']";
    const firstRowOptions = "//tbody[@role='rowgroup']//tr[1]//td[8]//span//div/button[4]";
    const deleteMenuItem = "(//div[contains(text(),'Delete')])[1]";

    logger.info('Searching for the template...');
    await templatePage.type(await templatePage.waitForVisible("//input[@placeholder='Type to search...']", TIMEOUTS.FLUENT_WAIT_TIMEOUT), 'wa_');

    // Wait for the debounced search API to refresh the table with matching "wa_" rows
    const nameElement = templatePage.el(firstTemplateName);
    await expect(nameElement, 'A "wa_" template must exist to be deleted').toContainText('wa_', {
      timeout: TIMEOUTS.FLUENT_WAIT_TIMEOUT,
    });
    const templateName = await templatePage.getText(nameElement);
    logger.info('Template name found: {}', templateName);

    logger.info('Opening options for the template row...');
    await (await templatePage.waitForClickable(firstRowOptions, TIMEOUTS.FLUENT_WAIT_TIMEOUT)).click();

    logger.info('Choosing Delete from the options menu...');
    await (await templatePage.waitForClickable(deleteMenuItem, TIMEOUTS.FLUENT_WAIT_TIMEOUT)).click();

    // Scope confirmation button to the Delete Template dialog so we never match a background label.
    const deleteDialog = page.getByRole('dialog', { name: 'Delete Template' });
    const confirmDeleteBtn = deleteDialog.getByRole('button', { name: 'Delete' });

    logger.info('Confirming Delete...');
    await expect(confirmDeleteBtn).toBeVisible({ timeout: TIMEOUTS.FLUENT_WAIT_TIMEOUT });
    await confirmDeleteBtn.click();
    logger.info('Delete confirmation clicked.');

    // Wait for the dialog to close once the deletion went through
    await expect(deleteDialog).toBeHidden({ timeout: TIMEOUTS.MEDIUM_WAIT });
  });
});
