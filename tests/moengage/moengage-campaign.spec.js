'use strict';
/**
 * Port of `io.chat360.tests.moengage.MoengageCamp`.
 *
 *  • priority 1..4 + dependsOnMethods  ->  serial mode on one shared browser session
 *  • GmailOTPReader (interactive OAuth)  ->  utils/gmail-otp.js (refresh-token based, polls for the e-mail)
 *  • helper.waitAndClick / waitAndSendKeys  ->  MoengagePage.clickWhenReady / fillWhenReady
 *  • driver.switchTo().window(tabs.get(1))  ->  session.openNewTab() makes the new tab the active page
 *
 * Skipped automatically when MoEngage credentials are not configured.
 */
const { test, expect, useSharedPage } = require('../../fixtures');
const { MoengagePage } = require('../../pages/MoengagePage');
const { getLatestOTP } = require('../../utils/gmail-otp');
const { moengageData } = require('../../data/campaign.data');
const { getConfigProperty, getDataProperty } = require('../../config/environment');
const { TIMEOUTS } = require('../../config/constants');
const { currentTimePrinter } = require('../../utils/helpers');
const logger = require('../../utils/logger');

const TAGS = ['@moengage', '@regression'];

test.describe('MoEngage', () => {
  test.describe.configure({ mode: 'serial', timeout: TIMEOUTS.TEST_TIMEOUT });

  test.beforeAll(() => {
    test.skip(!getDataProperty('moengage.email') || !getDataProperty('moengage.password'), 'MOENGAGE_EMAIL / MOENGAGE_PASSWORD are not configured');
  });

  const session = useSharedPage();
  /** @type {MoengagePage} */
  let moengagePage;
  let createdOnTime = '';

  test.beforeEach(() => {
    // @BeforeMethod setup(): always bind the page objects to the currently active tab
    moengagePage = new MoengagePage(session.page);
  });

  test('MoEngage | Login', { tag: TAGS }, async () => {
    const loginClickedAt = Date.now();
    await session.page.goto(getConfigProperty('moengage.url'));

    logger.info('Entering login credentials.');
    await moengagePage.fillWhenReady(moengagePage.emailInput, getDataProperty('moengage.email'));
    await moengagePage.fillWhenReady(moengagePage.passwordInput, getDataProperty('moengage.password'));
    await moengagePage.clickWhenReady(moengagePage.loginButton);
    logger.info('Login button clicked.');

    // Wait for either navigation away from /auth or the OTP screen before opening a fresh verification tab
    await Promise.any([
      session.page.waitForURL((url) => !url.href.includes('/auth'), { timeout: TIMEOUTS.SMALL_WAIT }),
      moengagePage.otpVerificationText.waitFor({ state: 'visible', timeout: TIMEOUTS.SMALL_WAIT }),
    ]).catch(() => {});
    const tab = await session.openNewTab({ activate: true });
    moengagePage = new MoengagePage(tab);
    await tab.goto(getConfigProperty('moengage.url'));

    if (tab.url().includes('/auth')) {
      logger.warn('Login may have failed. Checking for CAPTCHA.');
      await moengagePage.checkForCaptcha(); // skips this test (and so the chain) if a CAPTCHA is shown
    }

    const otpScreen = await moengagePage.otpVerificationText
      .waitFor({ state: 'visible', timeout: TIMEOUTS.MEDIUM_WAIT })
      .then(() => true)
      .catch(() => false);

    if (otpScreen) {
      logger.info('OTP Verification screen detected.');
      await moengagePage.passCodeInput.click();
      const otp = await getLatestOTP({ newerThan: loginClickedAt - 10_000 });
      expect(otp, 'OTP e-mail from MoEngage was not received in time').toBeTruthy();
      logger.info('Fetched OTP.');
      await moengagePage.fillWhenReady(moengagePage.passCodeInput, otp);
      await moengagePage.clickWhenReady(moengagePage.verifyButton);
    } else {
      logger.info('OTP screen not displayed. Continuing...');
    }

    await expect(tab, 'Login should end on the campaigns page').toHaveURL(/#\/campaigns\/all/, { timeout: TIMEOUTS.LONG_WAIT });
  });

  test('MoEngage | Create WhatsApp Campaign', { tag: TAGS }, async () => {
    const page = session.page;
    logger.info('Starting WhatsApp Campaign creation.');

    await moengagePage.hoverOverBrandImage();
    await moengagePage.clickWhenReady(moengagePage.createNew);
    await moengagePage.clickWhenReady(moengagePage.whatsAppOption);
    await moengagePage.clickWhenReady(moengagePage.oneTimeWhatsappOption);

    const campaignName = `${moengageData.campaignNamePrefix}${currentTimePrinter()}`;
    await moengagePage.fillWhenReady(moengagePage.campaignNameInput, campaignName);
    logger.info('Entered campaign name: {}', campaignName);

    await moengagePage.clickWhenReady(moengagePage.customSegmentButton);
    await moengagePage.fillWhenReady(moengagePage.searchToSelect, moengageData.segmentName);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    logger.info('Selected test segment.');

    await moengagePage.clickWhenReady(moengagePage.showCountButton);
    await moengagePage.waitForClickable(moengagePage.nextButton);
    await moengagePage.nextButton.hover();
    await moengagePage.nextButton.click();

    await moengagePage.clickWhenReady(moengagePage.senderDropdown);
    await moengagePage.clickWhenReady(moengagePage.senderOption);
    await moengagePage.clickWhenReady(moengagePage.templateDropdown);
    await moengagePage.clickWhenReady(moengagePage.templateOption);

    // Personalisation is optional
    try {
      if (await moengagePage.personalizationContainer.isVisible()) {
        await moengagePage.personalizationContainer.pressSequentially('@');
        await moengagePage.clickWhenReady(moengagePage.attributeDropdown);
        await moengagePage.clickWhenReady(moengagePage.ltvOption);
        await moengagePage.clickWhenReady(moengagePage.replaceTextOption);
        await moengagePage.fillWhenReady(moengagePage.fallbackInput, `this is fallback ${currentTimePrinter()}`);
        await moengagePage.clickWhenReady(moengagePage.doneButton);
        logger.info('Personalization configured.');
      }
    } catch (error) {
      logger.warn('Personalization failed or skipped: {}', error.message);
    }

    await page.keyboard.press('PageDown');
    await page.keyboard.press('PageDown');
  });

  test('MoEngage | Run Campaign and Verify', { tag: TAGS }, async () => {
    logger.info('Running the campaign...');
    await moengagePage.clickWhenReady(moengagePage.triggerDropdown);
    await moengagePage.clickWhenReady(moengagePage.mobileNumberOption);
    await moengagePage.fillWhenReady(moengagePage.mobileInput, moengageData.testMobileNumber);
    await moengagePage.clickWhenReady(moengagePage.testButton);
    await moengagePage.clickWhenReady(moengagePage.doneButton2);
    await moengagePage.clickWhenReady(moengagePage.nextButton2);
    await moengagePage.clickWhenReady(moengagePage.publishButton);
    await moengagePage.clickWhenReady(moengagePage.publishCampaignSubmitBtn);
    logger.info('Confirmed campaign publishing.');

    await moengagePage.waitForVisible(moengagePage.createdOnText);
    createdOnTime = await moengagePage.getText(moengagePage.createdOnText);
    logger.info('Campaign created at: {}', createdOnTime);
    expect(createdOnTime).toBeTruthy();
  });

  test('MoEngage | Verify Template Stats', { tag: TAGS }, async () => {
    // Selenium: System.setProperty("env","production") – the stats live in the PRODUCTION Chat360 app,
    // MoengagePage.verifyTemplateStats() addresses production explicitly.
    const stats = await moengagePage.verifyTemplateStats();
    expect(stats['Created On'], 'Template stats row should exist').toBeTruthy();
  });
});
