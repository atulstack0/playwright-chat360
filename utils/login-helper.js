'use strict';
/**
 * LoginHelper – port of `io.chat360.utils.helpers.LoginHelper`.
 * Reusable login flow so tests never duplicate it (and never spin up a second browser).
 */
const { expect } = require('@playwright/test');
const { LoginPage } = require('../pages/LoginPage');
const { FrameworkConstants } = require('../config/constants');
const { getBaseUrl } = require('../config/environment');
const logger = require('./logger');

const EXPECTED_LOGIN_SUCCESS = 'Login Successful';

/**
 * Full UI login with success validation.
 * @param {import('@playwright/test').Page} page
 */
async function performValidLogin(page) {
  logger.enter('performValidLogin');
  try {
    logger.info('STARTING LOGIN PROCESS');
    const loginPage = new LoginPage(page);

    // Step 1 – navigate
    await loginPage.open();

    // Step 2 – credentials
    logger.info('   +-- Email: {}', FrameworkConstants.LOGIN_EMAIL);
    await loginPage.login(FrameworkConstants.LOGIN_EMAIL, FrameworkConstants.LOGIN_PASSWORD);

    // Step 3 – validate
    const actual = await loginPage.getLoginStatus();
    logger.info("   +-- Actual: '{}' | Expected: '{}'", actual, EXPECTED_LOGIN_SUCCESS);
    expect(actual, `Valid Login Test Failed. Expected: '${EXPECTED_LOGIN_SUCCESS}' but found: '${actual}'`).toBe(
      EXPECTED_LOGIN_SUCCESS,
    );
    logger.info('LOGIN PROCESS COMPLETED SUCCESSFULLY');
  } catch (error) {
    logger.error('LOGIN PROCESS FAILED');
    logger.logException('performValidLogin', error);
    throw error;
  } finally {
    logger.exit('performValidLogin');
  }
}

/**
 * DeleteTemplate.isUserLoggedIn() generalised: go to the home page and log in only if the app
 * bounced us to the login screen. Cheap when a stored session (storageState) is in place.
 */
async function ensureLoggedIn(page) {
  await page.goto(`${getBaseUrl()}/home`, { waitUntil: 'load' });
  // The SPA redirects asynchronously – give it a moment to settle on either /login or the app
  await page.waitForURL(/login|auth|home|campaign|live-chats/, { timeout: 15_000 }).catch(() => {});
  if (/login|auth/.test(page.url())) {
    logger.info('User not logged in, performing login...');
    await performValidLogin(page);
  } else {
    logger.info('User already logged in, proceeding with test...');
  }
}

module.exports = { performValidLogin, ensureLoggedIn };
