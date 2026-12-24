'use strict';
/**
 * WebhookPage – port of `io.chat360.pages.WebhookPage` + the inline steps of WebhookTest.
 * Settings → Webhooks: create (with event selection), test-fire, save, delete.
 */
const { BasePage } = require('./BasePage');
const { TIMEOUTS } = require('../config/constants');
const logger = require('../utils/logger');
const { quoteForXPath } = require('../utils/helpers');

class WebhookPage extends BasePage {
  constructor(page) {
    super(page);
    this.settingsLink = "(//a[@href='/settings/*'])[1]";
    this.webhooksLink = 'a[href="/settings/webhooks"]';
    this.addWebhookButton = "(//button[normalize-space()='Add new webhook'])[1]";
    this.nameInput = "(//input[@name='name'])[1]";
    this.urlInput = "(//input[@name='url'])[1]";
    this.eventsDropdown = "//div[@class='w-full']//div[@class='pt-4']";
    this.testButton = "(//button[normalize-space()='Test'])[1]";
    this.testButtonVisibleAgain = "//button[@data-testid='button' and text()='Test']";
    this.saveButton = "(//button[normalize-space()='Save'])[1]";
    this.confirmYesButton = "(//button[normalize-space()='Yes'])[1]";
  }

  nameInList(name) {
    return `//span[normalize-space()=${quoteForXPath(name)}]`;
  }

  deleteButtonFor(name) {
    return `${this.nameInList(name)}/parent::td/parent::tr/td[4]/span/div/button[3]`;
  }

  async openWebhookSettings() {
    logger.info('Navigating to Settings page...');
    await this.clickWithJS(this.settingsLink);
    logger.info('Opening Webhooks settings...');
    await this.clickWithJS(this.webhooksLink);
  }

  async isListed(name) {
    return (await this.all(this.nameInList(name)).count()) > 0;
  }

  /** Removes a leftover webhook from an earlier run, then waits for it to vanish. */
  async deleteIfExists(name) {
    if (!(await this.isListed(name))) return false;
    logger.info("'{}' already exists. Deleting it first...", name);
    await this.delete(name);
    return true;
  }

  async delete(name) {
    await this.clickWithJS(this.deleteButtonFor(name));
    await this.waitForVisible(this.confirmYesButton);
    await this.clickWithJS(this.confirmYesButton);
    await this.waitForDisappear(this.nameInList(name));
    logger.info("'{}' webhook deleted.", name);
  }

  async startNewWebhook(name, payloadUrl) {
    logger.info("Clicking 'Add new webhook' button...");
    await this.clickWithJS(this.addWebhookButton);
    await this.type(await this.waitForPresent(this.nameInput), name);
    await this.type(await this.waitForPresent(this.urlInput), payloadUrl);
  }

  /**
   * Opens the multi-select and picks `count` events by walking the list upwards from the bottom
   * (ARROW_UP + ENTER × count) exactly like the Selenium test.
   */
  async selectEvents(count) {
    logger.info('Opening Events dropdown...');
    await this.clickWithJS(this.eventsDropdown);
    for (let i = 1; i <= count; i += 1) {
      logger.info('Selecting event option via ARROW_UP + ENTER (iteration {})...', i);
      await this.page.keyboard.press('ArrowUp');
      await this.page.waitForTimeout(300); // let the Mantine list move its highlight
      await this.page.keyboard.press('Enter');
      await this.page.waitForTimeout(300);
    }
  }

  /** Fires the "Lead Captured" test event and waits until the Test button is back (request sent). */
  async sendTestEvent() {
    logger.info("Clicking 'Lead Captured' test button...");
    await this.clickWithJS(this.testButton);
    await this.waitForPresent(this.testButtonVisibleAgain, TIMEOUTS.LONG_WAIT);
    logger.info('Test request sent successfully.');
  }

  async save() {
    await this.clickWithJS(this.saveButton);
  }

  async getListedName(name) {
    return this.getText(await this.waitForPresent(this.nameInList(name)));
  }
}

module.exports = { WebhookPage };
