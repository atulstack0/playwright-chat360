'use strict';
/**
 * Port of `io.chat360.tests.webhook.WebhookTest`.
 *
 *  • driver.switchTo().window(tabs.get(n))  ->  separate Page objects (`page`, `receiverPage`) – no handle juggling
 *  • Helper.sleep(2000) × many               ->  removed; auto-wait + web-first assertions
 *  • "exactly 10 snippets visible"           ->  expect.poll (the receiver page updates over a websocket)
 */
const { authedTest: test, expect } = require('../../fixtures');
const { WebhookPage } = require('../../pages/WebhookPage');
const { ensureLoggedIn } = require('../../utils/login-helper');
const { webhookData } = require('../../data/campaign.data');
const { TIMEOUTS } = require('../../config/constants');
const logger = require('../../utils/logger');

test.describe('Webhook', () => {
  /** @type {WebhookPage} */
  let webhookPage;

  test.beforeEach(async ({ page }) => {
    logger.info('Initializing WebhookPage...');
    webhookPage = new WebhookPage(page);
  });

  test('Webhook | Create and Verify Webhook', { tag: ['@webhook', '@smoke', '@regression'] }, async ({ page, context }) => {
    logger.info('Starting Webhook test...');
    const { name, payloadUrl, eventsToSelect, expectedSnippets } = webhookData;

    await ensureLoggedIn(page);

    await test.step('Open Settings → Webhooks', () => webhookPage.openWebhookSettings());

    // Clean slate: remove a webhook left over from a previous run
    await test.step('Delete leftover webhook (if any)', () => webhookPage.deleteIfExists(name));

    await test.step('Fill webhook name + payload URL', () => webhookPage.startNewWebhook(name, payloadUrl));
    await test.step(`Select ${eventsToSelect} events`, () => webhookPage.selectEvents(eventsToSelect));

    // Second "tab": the request-catcher page that displays every received payload
    const receiverPage = await context.newPage();
    await test.step('Open the request-catcher tab', async () => {
      logger.info('Navigating to webhook URL: {} ...', payloadUrl);
      await receiverPage.goto(payloadUrl);
      await page.bringToFront();
    });

    await test.step('Fire the "Lead Captured" test event', () => webhookPage.sendTestEvent());

    await test.step('Verify the receiver got the events', async () => {
      await receiverPage.bringToFront();
      const visibleSnippets = receiverPage.locator('div.snippet:visible');
      await expect
        .poll(() => visibleSnippets.count(), {
          message: `Exactly ${expectedSnippets} snippets should be visible on UI after selecting ${eventsToSelect} events.`,
          timeout: TIMEOUTS.FLUENT_WAIT_TIMEOUT,
        })
        .toBe(expectedSnippets);
      logger.info('Webhook receipt verified. {} snippets are visible.', expectedSnippets);
    });

    await test.step('Save the webhook and verify it is listed', async () => {
      await page.bringToFront();
      await webhookPage.save();
      const listed = await webhookPage.getListedName(name);
      expect(listed, 'Webhook name should be present in the webhook list.').toContain(name);
      logger.info('Webhook save verified. Webhook is present in the list.');
    });

    // Cleanup – Selenium clicked delete but never confirmed (the next run's pre-check cleaned up); confirm here.
    await test.step('Delete the created webhook (cleanup)', async () => {
      await webhookPage.delete(name);
      await receiverPage.close();
    });
  });
});
