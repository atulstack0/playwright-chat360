'use strict';
/**
 * SuperAdminPage – port of `io.chat360.pages.SuperAdminPage`.
 * Used to verify that a launched campaign produced a credit deduction.
 */
const { expect } = require('@playwright/test');
const { BasePage } = require('./BasePage');
const { TIMEOUTS } = require('../config/constants');
const { quoteForXPath } = require('../utils/helpers');
const logger = require('../utils/logger');

class SuperAdminPage extends BasePage {
  constructor(page) {
    super(page);
    this.searchAccountInput = this.el(
      "//input[@placeholder='Search Account'] | //input[contains(@class,'search')] | //input[@type='text']",
    );
    this.firstAccountResult = this.el(
      "//table//tbody//tr[1]//td[1]//a | //div[contains(@class,'account-row')] | //table//tbody//tr[1]",
    );
    this.accountNameCell = this.el("//tbody/tr[@role='row']/td[5]/span[1]");
    this.actionMenuBtn = this.el("//a//button[@type='button']//*[name()='svg']");
    this.creditTab = this.el("(//button[@role='tab'])[6]");
    this.generalTab = this.el("(//button[@role='tab'])[1]");
    logger.info('SuperAdminPage initialised | URL: {}', page.url());
  }

  async searchAccount(searchQuery) {
    logger.enter('searchAccount', searchQuery);
    await this.waitForVisible(this.searchAccountInput);
    await this.type(this.searchAccountInput, searchQuery);
    // Wait for the debounced search table to filter to the requested account before clicking row 1
    await expect(this.accountNameCell).toContainText(searchQuery, { timeout: TIMEOUTS.LONG_WAIT });
    logger.info("Search query entered | query: '{}'", searchQuery);
    logger.exit('searchAccount');
  }

  async clickFirstAccountResult() {
    logger.enter('clickFirstAccountResult');
    await this.waitForClickable(this.firstAccountResult);
    await this.safeClick(this.firstAccountResult);
    logger.exit('clickFirstAccountResult');
  }

  async isAccountNameDisplayed() {
    await this.waitForVisible(this.accountNameCell);
    const displayed = await this.isDisplayed(this.accountNameCell);
    logger.info("Account name visibility check | displayed: {} | text: '{}'", displayed, await this.getText(this.accountNameCell));
    return displayed;
  }

  async clickActionMenuButton() {
    await this.scrollIntoView(this.actionMenuBtn);
    await this.waitForClickable(this.actionMenuBtn);
    await this.safeClick(this.actionMenuBtn);
    logger.info('Action menu button clicked successfully');
  }

  async clickCreditTab() {
    await this.waitForClickable(this.creditTab);
    await this.safeClick(this.creditTab);
  }

  async clickGeneralTab() {
    await this.safeClick(this.generalTab);
  }

  /** Ledger line produced by the scheduler when a campaign is launched. */
  static deductionDescription(campaignName) {
    return `whatsapp Deduct from Scheduler ${campaignName}`;
  }

  deductionEntry(campaignName) {
    return this.el(`//tr//td[contains(normalize-space(.),${quoteForXPath(SuperAdminPage.deductionDescription(campaignName))})]`);
  }

  async waitForDeductionEntry(campaignName, timeout) {
    const entry = this.deductionEntry(campaignName);
    await entry.waitFor({ state: 'visible', timeout });
    return entry;
  }

  async getDeductionAmount(campaignName) {
    const description = SuperAdminPage.deductionDescription(campaignName);
    // Columns: Date (1), Remarks (2), Credit Type (3), Addition (4), Deduction (5), Balance (6), Channel (7), Category (8)
    const amountCell = this.el(`//tr[.//td[contains(normalize-space(.),${quoteForXPath(description)})]]/td[5]`);
    await this.waitForPresent(amountCell);
    const amount = await this.getText(amountCell);
    logger.info("Deduction amount for '{}': '{}'", campaignName, amount);
    return amount;
  }
}

module.exports = { SuperAdminPage };
