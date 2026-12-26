'use strict';
/**
 * WebhookPage – port of `io.chat360.pages.WebhookPage` + the inline steps of WebhookTest.
 * Settings → Webhooks: create (with event selection), test-fire, save, delete.
 */
const { expect } = require('@playwright/test');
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
    // Event* is a react-select multi-select backed by hidden <input name="event">.
    this.eventsDropdown = "//input[@name='event']/ancestor::div[contains(@class,'container')][1]//input[@type='text']";
    this.eventOptions = "div[id^='react-select-'][id*='-option-']";
    this.testButton = "(//button[normalize-space()='Test'])[1]";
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
    await this.waitForVisible(this.addWebhookButton, TIMEOUTS.LONG_WAIT);
    // Wait for skeleton placeholders to finish loading if table rows are rendered
    await this.page
      .locator("[class*='Skeleton_skeleton']")
      .first()
      .waitFor({ state: 'hidden', timeout: TIMEOUTS.MEDIUM_WAIT })
      .catch(() => {});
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
   * Opens the Event* react-select dropdown and picks `count` events that emit test payloads.
   * NOTE: On production, 'Template CTA Link Click', 'Template Failed Events', and 'Group *' events
   * currently do not emit payloads when clicking "Test" (reported as an application-level gap).
   */
  async selectEvents(count) {
    logger.info('Opening Events dropdown...');
    const input = await this.waitForPresent(this.eventsDropdown);
    const unsupportedTestEvents = new Set(['Template CTA Link Click', 'Template Failed Events']);
    let selected = 0;
    let skipIndex = 0;
    while (selected < count) {
      const options = this.all(this.eventOptions);
      if ((await options.count()) === 0) {
        await input.click({ force: true });
        await options.first().waitFor({ state: 'visible', timeout: TIMEOUTS.SMALL_WAIT });
      }
      const totalOptions = await options.count();
      if (skipIndex >= totalOptions) {
        throw new Error(
          `Only found ${selected} supported webhook event(s) out of ${count} requested (${totalOptions} visible options).`,
        );
      }
      const option = options.nth(skipIndex);
      const label = (await option.innerText()).trim();
      if (unsupportedTestEvents.has(label) || label.startsWith('Group ')) {
        skipIndex += 1;
        continue;
      }
      selected += 1;
      logger.info('Selecting event option {} ({}/{})...', label, selected, count);
      await option.click();
    }
  }

  /** Fires the "Lead Captured" test event and waits for the request / button cycle to settle. */
  async sendTestEvent() {
    logger.info("Clicking 'Lead Captured' test button...");
    const btn = await this.waitForClickable(this.testButton, TIMEOUTS.LONG_WAIT);
    const testResponse = this.page
      .waitForResponse((res) => res.request().method() === 'POST' && /webhook|test/i.test(res.url()), {
        timeout: TIMEOUTS.LONG_WAIT,
      })
      .catch(() => null);
    await this.safeClick(btn);
    // If the button briefly disables during dispatch, wait for it to finish; also await the POST when observable.
    await expect(btn).toBeDisabled({ timeout: 2_000 }).catch(() => {});
    await testResponse;
    await expect(this.loc(this.testButton)).toBeEnabled({ timeout: TIMEOUTS.LONG_WAIT });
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
