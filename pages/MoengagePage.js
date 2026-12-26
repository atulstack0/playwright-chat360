'use strict';
/**
 * MoengagePage – port of `io.chat360.pages.MoengagePage`.
 * Locators are kept verbatim (including the brittle absolute XPaths – candidates for data-testid
 * once the MoEngage dashboard exposes them).
 */
const { BasePage } = require('./BasePage');
const { LoginPage } = require('./LoginPage');
const { FrameworkConstants, TIMEOUTS } = require('../config/constants');
const { getConfigProperty } = require('../config/environment');
const { moengageData } = require('../data/campaign.data');
const { quoteForXPath } = require('../utils/helpers');
const logger = require('../utils/logger');

class MoengagePage extends BasePage {
  constructor(page) {
    super(page);
    const x = (selector) => this.el(selector);

    this.emailInput = x("//input[@id='email'] | //input[@placeholder='Enter your work email here']");
    this.passwordInput = x("//input[@id='password'] | //input[@placeholder='Enter your password here']");
    this.loginButton = x("//button[normalize-space()='Login']");
    this.createNew = x("//div[@class='sidebar_main-options']//div[1]");
    this.whatsAppOption = x("//span[normalize-space()='WhatsApp']");
    this.oneTimeWhatsappOption = x("//img[@alt='whatsapp One Time']");
    this.campaignNameInput = x("//input[@placeholder='Campaign Name']");
    this.customSegmentButton = x("//button[normalize-space()='Custom segment']");
    this.searchToSelect = x("//input[@placeholder='Search to select']");
    this.showCountButton = x("//button[normalize-space()='Show count']");
    this.nextButton = x("//button[normalize-space()='Next']");
    this.senderDropdown = x("//div[@placeholder='Select sender']//div[@class='mds-dropdown__trigger__inner']");
    this.senderOption = x(`//span[normalize-space()=${quoteForXPath(moengageData.senderLabel)}]`);
    this.templateDropdown = x("//div[contains(@placeholder,'Select template')]//div[@class='mds-dropdown__trigger__inner']");
    this.templateOption = x(`(//span[normalize-space()=${quoteForXPath(moengageData.templateLabel)}])[1]`);
    this.personalizationContainer = x("//div[@id='personalization_container']");
    this.attributeDropdown = x("//div[@placeholder='Select attribute']//div[@class='mds-dropdown__trigger__inner']");
    this.ltvOption = x("//span[normalize-space()='LTV']");
    this.replaceTextOption = x("//*[@id='1']/div/div[2]/div/div/div/div[3]/div/label");
    this.fallbackInput = x("//*[@id='1']/div/div[2]/div/div/div/div[3]/div[2]/label/div[1]/input");
    this.doneButton = x('/html/body/div[27]/div/div[3]/div/div/button[2]');
    this.triggerDropdown = x("//div[@placeholder='Select Option']//button[@type='button']");
    this.mobileNumberOption = x("//span[contains(text(),'Mobile Number (External/Not Registered with MoEnga')]");
    this.mobileInput = x(
      "//*[@id='react-Connector-Campaign']/div/div[2]/div/div[2]/div/div[2]/div/div/div/div[3]/div[2]/label/div[1]/input",
    );
    this.testButton = x(
      "//*[@id='react-Connector-Campaign']/div/div[2]/div/div[2]/div/div[2]/div/div/div/div[3]/div[3]/button",
    );
    this.doneButton2 = x("//button[normalize-space()='Done']");
    this.nextButton2 = x("//*[@id='react-Connector-Campaign']/div/div[2]/div/div[2]/div/div[3]/button[2]");
    this.publishButton = x("//*[@id='react-Connector-Campaign']/div/div[2]/div/div[2]/div/div[2]/button[2]");
    this.publishCampaignSubmitBtn = x("(//button[@type='button'][normalize-space()='Publish'])[2]");
    this.createdOnText = x("//article[@class='w-100']/p");
    this.otpVerificationText = x("(//h2[normalize-space()='OTP Verification'])[1]");
    this.verifyButton = x("//button[normalize-space()='Verify']");
    this.passCodeInput = x("(//input[@id='0'])[1]");
    this.brandImage = x('//img');
  }

  /** Helper.waitAndClick */
  async clickWhenReady(target) {
    await this.waitForClickable(target);
    await this.safeClick(target);
  }

  /** Helper.waitAndSendKeys (clears existing value, then fills) */
  async fillWhenReady(target, text) {
    const locator = await this.waitForVisible(target);
    await locator.fill(text);
  }

  async hoverOverBrandImage() {
    logger.info('Waiting for brand image to be visible and hovering over it.');
    await this.waitForVisible(this.brandImage);
    await this.brandImage.hover();
  }

  /**
   * MoEngage "Template stats" verification on the Chat360 PRODUCTION app:
   * opens an isolated BrowserContext so Chat360 cookies/session never mix with MoEngage's context.
   */
  async verifyTemplateStats() {
    const browser = this.page.context().browser();
    const isolatedContext = browser
      ? await browser.newContext({ viewport: this.page.viewportSize() || { width: 1920, height: 1080 }, ignoreHTTPSErrors: true })
      : null;
    const tab = isolatedContext ? await isolatedContext.newPage() : await this.page.context().newPage();
    if (isolatedContext) {
      isolatedContext.setDefaultTimeout(TIMEOUTS.IMPLICIT_WAIT);
      isolatedContext.setDefaultNavigationTimeout(TIMEOUTS.EXTRA_LONG_WAIT);
    }
    const chat360 = new BasePage(tab);
    try {
      logger.info('Opened isolated tab for Chat360 (production).');
      await chat360.goto(getConfigProperty('production.chat360.login.url'));

      await chat360.waitForVisible("//img[@alt='Chat360']");
      if (tab.url().includes('login')) {
        const loginPage = new LoginPage(tab);
        await loginPage.login(FrameworkConstants.LOGIN_EMAIL, FrameworkConstants.LOGIN_PASSWORD);
        await tab.waitForURL((url) => !url.pathname.includes('login'), { timeout: TIMEOUTS.MEDIUM_WAIT }).catch(() => {});
      }

      await chat360.goto(getConfigProperty('production.chat360.whatsapp_templete.url'));
      const search = chat360.el("//input[@placeholder='Type to search...']");
      await chat360.safeClick(search);
      await chat360.type(search, moengageData.statsTemplateName);
      logger.info('Searching for template: {}', moengageData.statsTemplateName);

      const statsButton = await chat360.waitForClickable("(//button[@type='button'])[31]");
      await chat360.safeClick(statsButton);
      logger.info('Clicked on Template Stats button.');

      const searchNumber = await chat360.waitForPresent("//input[@placeholder='Search number']");
      await chat360.type(searchNumber, moengageData.statsSearchNumber);
      logger.info('Searched for number: {}', moengageData.statsSearchNumber);

      const columns = [
        'Created On',
        'Number',
        'Status',
        'Delivered',
        'Read',
        'Template Source',
        'Response Status',
        'First Response',
        'First Response Time',
      ];
      const values = {};
      for (let i = 0; i < columns.length; i += 1) {
        const cellXpath = i === 0 ? "(//td[@role='cell'])[1]/span[1]" : `(//td[@role='cell'])[${i + 1}]`;
        const cell = await chat360.waitForPresent(cellXpath, TIMEOUTS.SMALL_WAIT * 2);
        values[columns[i]] = await chat360.getText(cell);
        logger.info('{}: {}', columns[i], values[columns[i]]);
      }

      if (values['Template Source'] === 'MoEngage') logger.info('Template Source is MoEngage');
      else logger.warn('Template Source is not MoEngage');
      return values;
    } finally {
      await tab.close().catch(() => {});
      if (isolatedContext) await isolatedContext.close().catch(() => {});
    }
  }
}

module.exports = { MoengagePage };
