'use strict';
/**
 * Port of `io.chat360.tests.livechat.DLPLroomCreationUat`.
 *
 * Creates N rooms through the real chat widget embedded on the DLPL UAT blog page. Selenium launched a new
 * incognito ChromeDriver per iteration; Playwright gives every iteration an isolated BrowserContext
 * (cookies/storage are never shared = incognito semantics) which is far cheaper than a new browser process.
 *
 * Tagged @utility – excluded from the overall run. The rooms are independent so they execute in parallel.
 */
const { test, expect } = require('../../fixtures');
const { widgetData } = require('../../data/campaign.data');
const { randomAlphabetic, randomNumeric } = require('../../utils/helpers');
const { TIMEOUTS } = require('../../config/constants');
const logger = require('../../utils/logger');

test.describe('DLPL | Widget room creation', () => {
  for (let i = 1; i <= widgetData.roomsToCreate; i += 1) {
    test(`DLPL | Create room via widget #${i}`, { tag: ['@utility', '@livechat'] }, async ({ browser }) => {
      logger.info('--- Starting Room Creation Iteration: {} ---', i);

      // 1. Isolated "incognito" session
      const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
      const page = await context.newPage();

      try {
        // 2. Open the page and the widget
        await page.goto(widgetData.url);
        await page.locator('.chat360__btn-open-widget').click({ timeout: 15_000 });

        // 3. Everything else happens inside the widget iframe
        const widget = page.frameLocator("iframe[src*='clientwidget']");
        await widget.locator("xpath=//span[text()='Chat'] | //p[text()='Chat'] | //div[normalize-space()='Chat']").first().click();

        const typeHere = widget
          .locator("xpath=//input[contains(@placeholder, 'Type Here')] | //textarea[contains(@placeholder, 'Type Here')]")
          .first();

        // 4. Bot asks for name, then phone number
        await typeHere.fill(`${randomAlphabetic(5)} ${randomAlphabetic(5)}`);
        await typeHere.press('Enter');

        // the same input is re-used for the next question – wait until it is empty again, then answer
        await expect(typeHere).toHaveValue('', { timeout: TIMEOUTS.MEDIUM_WAIT });
        await typeHere.fill(`9${randomNumeric(9)}`);
        await typeHere.press('Enter');

        // 5. Pick a random menu option
        const option = widgetData.menuOptions[Math.floor(Math.random() * widgetData.menuOptions.length)];
        logger.info('Selecting menu option: {}', option);
        const optionButton = widget.locator(`xpath=//*[contains(text(), '${option}')]`).first();
        await optionButton.click({ timeout: TIMEOUTS.LONG_WAIT });
        await expect(optionButton).toBeVisible();
      } finally {
        await context.close();
      }
    });
  }
});
