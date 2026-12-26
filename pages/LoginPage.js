'use strict';
/**
 * LoginPage – port of `io.chat360.pages.LoginPage` (PageFactory @FindBy -> lazy Locators).
 */
const { BasePage } = require('./BasePage');
const { FrameworkConstants, TIMEOUTS } = require('../config/constants');
const { getConfigProperty, getCurrentEnvironment, getBaseUrl } = require('../config/environment');
const logger = require('../utils/logger');

class LoginPage extends BasePage {
  constructor(page) {
    super(page);
    // Locators (identical XPaths to the Selenium page object)
    this.usernameField = this.el("//input[@name='email']");
    this.passwordField = this.el("//input[@name='password']");
    this.loginButton = this.el("//button[@type='submit']");
    this.notificationDescription = this.el("//div[contains(@class, 'mantine-Notification-description')]");
    logger.info('LoginPage initialized for URL: {}', page.url());
  }

  /**
   * Navigates to `<base url><login.path>` (what every @BeforeMethod / navigateToLoginPage did).
   * The base URL is the selected ENV's URL unless CHAT360_URL overrides it (custom deployments, mock server).
   */
  async open() {
    const baseUrl = getBaseUrl();
    const loginPath = getConfigProperty('login.path');
    logger.info('Environment: {} | Login URL: {}', getCurrentEnvironment(), baseUrl + loginPath);
    await this.goto(baseUrl + loginPath);
  }

  async enterUsername(username) {
    logger.info('Entering username: {}', username);
    await this.type(this.usernameField, username);
  }

  async enterPassword(password) {
    logger.info('Entering password (masked for security)');
    await this.type(this.passwordField, password);
  }

  async clickLogin() {
    logger.info('Clicking login button');
    await this.waitForClickable(this.loginButton);
    await this.safeClick(this.loginButton);
  }

  /** Convenience for the 3-step sequence used by almost every test. */
  async login(email, password) {
    await this.enterUsername(email);
    await this.enterPassword(password);
    await this.clickLogin();
  }

  /** Inline form-validation message (e.g. "Invalid email address") or "No validation error". */
  async placeHolderValidation() {
    logger.enter('placeHolderValidation');
    try {
      const error = this.el(FrameworkConstants.ERROR_MSG_XPATH);
      await error.waitFor({ state: 'visible', timeout: TIMEOUTS.FLUENT_WAIT_TIMEOUT });
      const text = await this.getText(error);
      logger.info("Placeholder validation error: '{}'", text);
      return text;
    } catch (error) {
      logger.info('No placeholder validation error found: {}', error.message);
      return 'No validation error';
    } finally {
      logger.exit('placeHolderValidation');
    }
  }

  /**
   * Returns the toast text if one appears (error cases), otherwise "Login Successful" when the app
   * redirected to an authenticated page (/home, /bots, etc.). Races both signals so a successful
   * login returns immediately instead of always burning the 10 s Selenium wait.
   */
  async getLoginStatus() {
    const timeout = TIMEOUTS.EXPLICIT_WAIT;
    const authenticatedUrlPattern = /\/(home|bots|dashboard|campaign|live-chats)/;
    const outcome = await Promise.any([
      this.notificationDescription.waitFor({ state: 'visible', timeout }).then(() => 'toast'),
      this.page.waitForURL(authenticatedUrlPattern, { timeout }).then(() => 'authenticated'),
    ]).catch(() => null);

    if (outcome === 'toast') return this.getText(this.notificationDescription);
    if (outcome === 'authenticated' || authenticatedUrlPattern.test(this.page.url())) {
      return FrameworkConstants.LOGIN_SUCCESS_MSG;
    }
    return 'Login Failed: No error message found and did not redirect to dashboard.';
  }

  async isRecaptchaDisplayed() {
    logger.enter('isRecaptchaDisplayed');
    try {
      const recaptcha = this.el(FrameworkConstants.RECAPTCHA_XPATH);
      await recaptcha.waitFor({ state: 'visible', timeout: TIMEOUTS.SMALL_WAIT });
      logger.info('reCAPTCHA element found and is displayed');
      return true;
    } catch (error) {
      logger.info('reCAPTCHA element not found: {}', error.message);
      return false;
    } finally {
      logger.exit('isRecaptchaDisplayed');
    }
  }
}

module.exports = { LoginPage };
