'use strict';
/**
 * Port of `io.chat360.tests.bot.BotVisible`.
 * Uses `authedTest`, so login happens once per worker (Selenium: LoginHelper.performValidLogin per test).
 */
const { authedTest: test, expect } = require('../../fixtures');
const { BotsPage } = require('../../pages/BotsPage');
const { ensureLoggedIn } = require('../../utils/login-helper');

test.describe('Bot', () => {
  test('Bot | Bots are visible', { tag: ['@bot', '@regression'] }, async ({ page }) => {
    await ensureLoggedIn(page);

    const botsPage = new BotsPage(page);
    await botsPage.open();

    const botNames = await botsPage.getBotNames();

    // The Selenium test only logged the names; asserting at least one is the point of "BotVisible".
    expect(botNames.length, 'At least one bot should be listed').toBeGreaterThan(0);
  });
});
