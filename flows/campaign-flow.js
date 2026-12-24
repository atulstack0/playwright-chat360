'use strict';
/**
 * CampaignFlow – reusable campaign steps.
 *
 * In Selenium, `CampaignDeductionTest` instantiated `CampaignTests`, injected its WebDriver and called the
 * @Test methods as plain methods. Re-using test bodies like that is fragile, so in Playwright the steps live in
 * this flow object and BOTH specs (campaign.spec.js, campaign-deduction.spec.js) call it.
 */
const { CampaignPage } = require('../pages/CampaignPage');
const { performValidLogin } = require('../utils/login-helper');
const { campaignData } = require('../data/campaign.data');
const { currentTimePrinter } = require('../utils/helpers');
const { getCurrentEnvironment } = require('../config/environment');
const logger = require('../utils/logger');

class CampaignFlow {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.campaignPage = new CampaignPage(page);
    /** Name of the last campaign created – readable by other tests (CampaignTests.lastCreatedCampaignName) */
    this.lastCreatedCampaignName = null;
  }

  async performLogin() {
    logger.info('Performing valid login in environment: {}', getCurrentEnvironment());
    await performValidLogin(this.page);
    logger.info('Login successful.');
  }

  async navigateToCampaignPage() {
    await this.campaignPage.goToCampaignPage();
    logger.info('Navigation to Campaign page completed successfully');
  }

  async clickCreateNewCampaign() {
    await this.campaignPage.clickCreateNewCampaign();
    logger.info('Create New Campaign click completed successfully');
  }

  async fillCampaignDetails() {
    const campaignName = `${campaignData.campaignNamePrefix}${currentTimePrinter()}`;
    this.lastCreatedCampaignName = campaignName;
    logger.logStructured('INFO', 'Campaign Details', 'Campaign Name', campaignName, 'Environment', getCurrentEnvironment());

    await this.campaignPage.enterCampaignName(campaignName);
    await this.campaignPage.selectBusinessNumber();
    logger.info('Campaign details fill completed successfully');
  }

  async addTemplateMessage() {
    const templateName = campaignData.templateName;
    logger.logStructured('INFO', 'Template Details', 'Template Name', templateName, 'Environment', getCurrentEnvironment());
    await this.campaignPage.addTemplateMessage(templateName);
    logger.info('Template message addition completed successfully');
  }

  async userRecipientsSection() {
    const filePath = campaignData.recipientsFile;
    logger.logStructured('INFO', 'Recipient File', 'Upload File Path', filePath, 'Environment', getCurrentEnvironment());
    await this.campaignPage.uploadRecipientsAndMap(filePath);
    await this.campaignPage.continueToTest();
    logger.info('Recipients section test completed successfully');
  }

  async verifyTestSection() {
    const { testNumber, userName, testEmail } = campaignData.testMessage;
    logger.logStructured('INFO', 'Test Message Details', 'Test Number', testNumber, 'User Name', userName, 'Test Email', testEmail);
    await this.campaignPage.sendTestMessage(testNumber, userName, testEmail);
    logger.info('Verify test section completed successfully');
  }

  async verifyScheduleSection() {
    await this.campaignPage.reviewAndLaunch();
    logger.info('Verify Schedule section completed successfully');
  }

  /** Runs every step in order (used by the Campaign Deduction test). */
  async createAndLaunchCampaign() {
    await this.performLogin();
    await this.navigateToCampaignPage();
    await this.clickCreateNewCampaign();
    await this.fillCampaignDetails();
    await this.addTemplateMessage();
    await this.userRecipientsSection();
    await this.verifyTestSection();
    await this.verifyScheduleSection();
    return this.lastCreatedCampaignName;
  }
}

module.exports = { CampaignFlow };
