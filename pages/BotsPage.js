'use strict';
/**
 * BotsPage – the inline locators of BotVisible.java extracted into a page object.
 */
const { BasePage } = require('./BasePage');
const { TIMEOUTS } = require('../config/constants');
const { getBaseUrl } = require('../config/environment');
const logger = require('../utils/logger');

class BotsPage extends BasePage {
  constructor(page) {
    super(page);
    this.botsNavLink = this.el("//a[@href='/bots']");
    this.botGrid = this.el('.mantine-Grid-col');
    this.botNames = this.all('.mantine-Grid-col h6');
  }

  async open() {
    if (!this.page.url().includes('/bots')) {
      if (await this.isDisplayed(this.botsNavLink)) {
        await this.safeClick(this.botsNavLink);
      } else {
        await this.goto(`${getBaseUrl()}/bots`);
      }
    }
    await this.waitForVisible(this.botGrid, TIMEOUTS.FLUENT_WAIT_TIMEOUT);
  }

  /** @returns {Promise<string[]>} visible bot names */
  async getBotNames() {
    const names = (await this.botNames.allInnerTexts()).map((n) => n.trim());
    logger.info('Total bots: {}', names.length);
    names.forEach((name) => logger.info('Bot Name: {}', name));
    return names;
  }
}

module.exports = { BotsPage };
