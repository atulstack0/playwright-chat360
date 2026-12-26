'use strict';
/**
 * CampaignPage – port of `io.chat360.pages.CampaignPage`.
 * WhatsApp campaign wizard: details → template → recipients → test → schedule/launch.
 */
const path = require('path');
const { expect } = require('@playwright/test');
const { BasePage } = require('./BasePage');
const { FrameworkConstants, TIMEOUTS, KNOWN_BUSINESS_NUMBER_IDS } = require('../config/constants');
const { getCurrentEnvironment } = require('../config/environment');
const { campaignData } = require('../data/campaign.data');
const executionLogger = require('../utils/execution-logger');
const logger = require('../utils/logger');
const { quoteForXPath } = require('../utils/helpers');

class CampaignPage extends BasePage {
  constructor(page) {
    super(page);

    // Tracks the last campaign for the execution log (was used by ExecutionReportXlsx)
    this.lastCampaignName = '';
    this.lastTemplateUsed = '';
    this.lastRecipientsFile = '';

    // ── Locators (same XPaths as the @FindBy annotations) ───────────────────
    this.navCampaignLink = this.el("//a[@href='/campaign']");
    this.campaignPageHeader = this.el("(//h1[normalize-space()='Campaigns'])[1]");
    this.createNewCampaignBtn = this.el("//span[normalize-space()='Create New Campaign']");
    this.campaignNameInput = this.el("//input[@placeholder='Enter Campaign Name']");
    this.selectNumberInput = this.el("(//input[@placeholder='Select Number'])[1]");
    this.selectedNumberHiddenInput = this.el("(//input[@name='number[value]'])");
    this.addTemplateBtn = this.el("(//span[normalize-space()='Add Template Message'])[1]");
    this.searchTemplateInput = this.el("//input[@placeholder='Search for a template']");
    this.selectTemplateBtn = this.el("//span[normalize-space()='Select Template']");
    this.continueAddRecipientsBtn = this.el("//span[normalize-space()='Continue to Add Recipients']");
    this.uploadFileBtn = this.el(
      "//span[normalize-space()='Upload File'] | //button[.//span[normalize-space()='Upload File']]",
    );
    this.fileInputXlsx = this.el("//input[@type='file' and (contains(@accept, '.xlsx') or not(@accept))]");
    this.mapParametersModalTitle = this.el("//div[contains(text(),'Map Parameters')]");
    this.mapParametersSubmitBtn = this.el("(//span[normalize-space()='Map Parameters'])[1]");
    this.testSectionTitle = this.el("//div[contains(text(),'Test')]");
    this.testNumberInput = this.el("//input[@type='tel' and contains(@class, 'form-control')]");
    this.userNameInput = this.el("//input[@type='text' and @placeholder='Enter Username value']");
    this.testEmailInput = this.el("//input[@type='text' and (@placeholder='Enter Env value' or @placeholder='Enter Useremail value')]");
    this.sendTestMessageBtn = this.el(
      "//span[contains(@class, 'mantine-Button-label') and normalize-space()='Send Test Message']",
    );
    this.successToastTitle = this.el(
      "//div[contains(@class, 'mantine-Notification-title') and normalize-space()='Success']",
    );
    this.successToastMsg = this.el(
      "//div[contains(@class, 'mantine-Notification-description') and normalize-space()='Message sent successfully']",
    );
    this.scheduleStepLabel = this.el(
      "//div[contains(@class, 'mantine-Stepper-stepLabel') and normalize-space()='Step 4']",
    );
    this.scheduleStepDesc = this.el(
      "//div[contains(@class, 'mantine-Stepper-stepDescription')]//div[normalize-space()='Schedule']",
    );
    this.reviewAndLaunchBtn = this.el(
      "//span[contains(@class, 'mantine-Button-label') and normalize-space()='Review And Launch']",
    );
    this.submitBtn = this.el("//button[@type='submit']");
    this.confirmationTitle = this.el(
      "//h2[contains(@class, 'mantine-Modal-title') and normalize-space()='Confirmation']",
    );
    this.yesBtn = this.el("//button[normalize-space()='Yes']");
    this.continueToTestBtn = this.el("(//span[normalize-space()='Continue To Test'])[1]");
  }

  // ── Actions ───────────────────────────────────────────────────────────────
  async goToCampaignPage() {
    logger.info('Navigate to Campaign page');
    await this.waitForClickable(this.navCampaignLink);
    await this.safeClick(this.navCampaignLink);
    await this.waitForVisible(this.campaignPageHeader, TIMEOUTS.FLUENT_WAIT_TIMEOUT);
  }

  async clickCreateNewCampaign() {
    logger.enter('clickCreateNewCampaign');
    try {
      await this.waitForClickable(this.createNewCampaignBtn);
      await this.safeClick(this.createNewCampaignBtn);
    } catch (error) {
      logger.logException('Create New Campaign click failed', error);
      throw error;
    } finally {
      logger.exit('clickCreateNewCampaign');
    }
  }

  async enterCampaignName(campaignName) {
    logger.info('Enter campaign name');
    await this.waitForClickable(this.campaignNameInput);
    await this.type(this.campaignNameInput, campaignName);
    this.lastCampaignName = campaignName;
  }

  /**
   * Opens the "Select Number" combobox and arrow-selects options until the hidden input holds one of
   * the known/valid business numbers (same retry loop as the Selenium version, minus the fixed sleeps).
   */
  async selectBusinessNumber() {
    const businessNumber = FrameworkConstants.BUSINESS_NUMBER;
    const maxTries = 10;
    let attempts = 0;
    let selectedValue = null;
    while (attempts < maxTries) {
      const value = await this.selectedNumberHiddenInput.inputValue().catch(() => null);
      logger.info('Attempt {}: Current value = {}', attempts + 1, value);
      if (value && (KNOWN_BUSINESS_NUMBER_IDS.some((id) => value.includes(id)) || value === businessNumber)) {
        selectedValue = value;
        logger.info('Valid business number selected: {}', value);
        break;
      }
      await this.selectNumberInput.click();
      await this.selectNumberInput.press('ArrowDown');
      await this.selectNumberInput.press('Enter');
      // Wait for the combobox hidden input to update instead of sleeping blindly
      await expect
        .poll(() => this.selectedNumberHiddenInput.inputValue().catch(() => null), { timeout: 2_000, intervals: [150, 250] })
        .not.toBe(value)
        .catch(() => {});
      attempts += 1;
    }
    if (!selectedValue) {
      throw new Error(`Failed to select a valid business number (expected ${businessNumber} or a known UUID) after ${maxTries} attempts.`);
    }
  }

  async addTemplateMessage(templateName) {
    logger.info('Add Template Message');
    await this.waitForClickable(this.addTemplateBtn);
    await this.safeClick(this.addTemplateBtn);

    await this.waitForClickable(this.searchTemplateInput);
    await this.safeClick(this.searchTemplateInput);
    await this.type(this.searchTemplateInput, templateName);
    this.lastTemplateUsed = templateName;

    const templateCard = await this.findTemplateCard(templateName);
    await this.safeClick(templateCard);

    await this.waitForClickable(this.selectTemplateBtn);
    await this.safeClick(this.selectTemplateBtn);
    await this.waitForClickable(this.continueAddRecipientsBtn);
    await this.safeClick(this.continueAddRecipientsBtn);
  }

  /** Uploads the recipients Excel, maps template parameters to columns, waits for the modal to close. */
  async uploadRecipientsAndMap(filePath) {
    logger.info('Upload recipients file & map parameters: {}', filePath);
    this.lastRecipientsFile = filePath;

    await this.waitForClickable(this.uploadFileBtn);
    await this.safeClick(this.uploadFileBtn);
    // setInputFiles works on the hidden <input type=file>, no OS dialog involved
    await this.fileInputXlsx.setInputFiles(filePath);

    await this.waitForVisible(this.mapParametersModalTitle);
    await this.mapTemplateParameters();
    await this.waitForDisappear(this.mapParametersModalTitle);
  }

  async continueToTest() {
    logger.info('Locating Continue to Test button');
    await this.waitForClickable(this.continueToTestBtn);
    await this.safeClick(this.continueToTestBtn);
    logger.info('Continue to Test button clicked');
  }

  async sendTestMessage(testNumber, userName, testEmail) {
    logger.info('Fill & send test message');

    await expect(this.testSectionTitle, 'Test section is not visible').toBeVisible({ timeout: TIMEOUTS.LONG_WAIT });

    // Ensure the phone input ends up as exactly +91<10-digit-number> (react-phone-input-2 may keep or drop +91)
    const digits = String(testNumber).replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    await this.testNumberInput.waitFor({ state: 'visible', timeout: TIMEOUTS.LONG_WAIT });
    await this.testNumberInput.fill(`+91${digits}`);
    const afterFill = (await this.testNumberInput.inputValue()).replace(/\D/g, '');
    if (afterFill !== `91${digits}`) {
      await this.testNumberInput.click();
      await this.testNumberInput.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
      await this.testNumberInput.press('Backspace');
      await this.testNumberInput.pressSequentially(`91${digits}`, { delay: 10 });
    }
    await this.type(this.userNameInput, userName);
    await this.type(this.testEmailInput, testEmail);

    await this.waitForClickable(this.sendTestMessageBtn);
    await this.safeClick(this.sendTestMessageBtn);

    // Wait specifically for the test-message toast (avoid matching an earlier "Success" toast from Step 2)
    await this.waitForVisible(this.successToastMsg, TIMEOUTS.FLUENT_WAIT_TIMEOUT).catch(async () => {
      await this.waitForVisible(this.successToastTitle, TIMEOUTS.SMALL_WAIT);
      logger.warn("Toast title 'Success' seen, but the 'Message sent successfully' description was not visible");
    });

    // "Did you receive the test message on 91XXXXXXXXXX?"
    const fullTestNumber = `91${digits}`;
    const expectedMsg = `Did you receive the test message on ${fullTestNumber}?`;
    await expect(this.confirmationTitle, 'Confirmation popup is not visible').toBeVisible({ timeout: TIMEOUTS.LONG_WAIT });

    const confirmationMsg = this.el(
      `//div[contains(@class, 'mantine-Text-root') and normalize-space()=${quoteForXPath(expectedMsg)}]`,
    );
    await expect(confirmationMsg, 'Confirmation popup message is not visible').toBeVisible({ timeout: TIMEOUTS.LONG_WAIT });

    await this.waitForClickable(this.yesBtn);
    await this.safeClick(this.yesBtn);
  }

  async reviewAndLaunch() {
    logger.info('Review & Launch from Schedule section');

    await expect(this.scheduleStepLabel, 'Step 4 label is not visible in the schedule section').toBeVisible({
      timeout: TIMEOUTS.LONG_WAIT,
    });
    await expect(this.scheduleStepDesc, 'Schedule section description is not visible').toBeVisible({
      timeout: TIMEOUTS.LONG_WAIT,
    });

    await this.waitForClickable(this.reviewAndLaunchBtn);
    await this.safeClick(this.reviewAndLaunchBtn);
    await this.waitForClickable(this.submitBtn);
    await this.safeClick(this.submitBtn);

    // The confirmation may or may not show up (or may already be gone) – never fail the launch on it
    await this.confirmationTitle
      .waitFor({ state: 'visible', timeout: TIMEOUTS.FLUENT_WAIT_TIMEOUT })
      .catch(() => logger.debug('Confirmation title did not appear immediately or already passed'));

    try {
      const fileName = path.basename(this.lastRecipientsFile || '') || this.lastRecipientsFile;
      executionLogger.logCampaign(getCurrentEnvironment(), this.lastCampaignName, this.lastTemplateUsed, fileName, 'Launched');
      logger.info('Campaign logged: {}', this.lastCampaignName);
    } catch (error) {
      logger.error('Failed to log campaign: {}', error.message);
    }
  }

  // ── Private helpers ───────────────────────────────────────────────────────
  async mapTemplateParameters() {
    logger.info('=== Starting Parameter Mapping ===');
    for (const [parameterName, columnName] of campaignData.parameterMapping) {
      await this.mapParameter(parameterName, columnName);
    }
    await this.waitForClickable(this.mapParametersSubmitBtn);
    await this.safeClick(this.mapParametersSubmitBtn);
    logger.info('=== Parameter Mapping Completed Successfully ===');
  }

  async mapParameter(parameterName, columnName) {
    try {
      const parameterRow = this.el(`//div[contains(@class,'mantine-Text-root') and contains(text(),'{{${parameterName}}}')]`);
      await this.waitForPresent(parameterRow);

      const combobox = parameterRow
        .locator("xpath=./ancestor::div[contains(@class,'mantine-Group-root')]//div[@role='combobox']")
        .first();
      await this.waitForClickable(combobox);
      await this.safeClick(combobox);

      const columnOption = this.el(
        `//div[contains(@class,'mantine-Select-dropdown')]//div[text()=${quoteForXPath(columnName)}]`,
      );
      await this.waitForClickable(columnOption);
      await this.safeClick(columnOption);
      await columnOption.waitFor({ state: 'hidden', timeout: TIMEOUTS.SMALL_WAIT }).catch(() => {});
    } catch (error) {
      logger.error("Failed to map parameter '{}' to column '{}': {}", parameterName, columnName, error.message);
      throw error;
    }
  }

  async findTemplateCard(containsText) {
    const card = this.el(`//*[contains(text(),${quoteForXPath(containsText)})]`);
    try {
      await this.waitForClickable(card, TIMEOUTS.MEDIUM_WAIT);
      return card;
    } catch (error) {
      logger.error('Template card not found. Printing available templates for debugging');
      const available = await this.all(
        "//div[contains(@class,'template-card') or contains(@class,'template-row')]//*[self::span or self::div][string-length(text()) > 0]",
      ).allInnerTexts();
      available.forEach((text) => logger.info('Available template: {}', text));
      throw error;
    }
  }
}

module.exports = { CampaignPage };
