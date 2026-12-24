'use strict';
/**
 * Port of `io.chat360.tests.login.LoginTest` (TestNG, 5 @Test methods).
 *
 *  • @BeforeMethod setupLoginPage  ->  test.beforeEach
 *  • 5 copy/pasted tests           ->  1 data-driven loop over data/login.data.js
 *  • priority = n                  ->  declaration order (tests are independent, so they also run in parallel)
 *  • Assert.assertEquals(a, e, m)  ->  expect(a, m).toBe(e)
 */
const { test, expect } = require('../../fixtures');
const { LoginPage } = require('../../pages/LoginPage');
const { loginScenarios, resolve } = require('../../data/login.data');
const { getCurrentEnvironment } = require('../../config/environment');
const logger = require('../../utils/logger');

test.describe('Login', () => {
  /** @type {LoginPage} */
  let loginPage;

  test.beforeEach(async ({ page }) => {
    logger.info('Initializing test in environment: {}', getCurrentEnvironment());
    loginPage = new LoginPage(page);
    await loginPage.open();
  });

  for (const scenario of loginScenarios) {
    test(scenario.name, { tag: scenario.tags }, async () => {
      logger.info('Running: {}', scenario.name);

      await loginPage.enterUsername(resolve(scenario.username));
      await loginPage.enterPassword(resolve(scenario.password));
      await loginPage.clickLogin();

      const actualMessage =
        scenario.validator === 'placeholder' ? await loginPage.placeHolderValidation() : await loginPage.getLoginStatus();

      expect(actualMessage, scenario.failureMessage).toBe(scenario.expected);
    });
  }

  /**
   * `testLoginWithRecaptcha` existed in LoginTest.java but was NOT annotated with @Test (never executed).
   * It is kept as an explicitly skipped test so the intent is not lost; remove `.skip` once the
   * reCAPTCHA scenario can be triggered deterministically.
   */
  test.skip('Login | Login With reCAPTCHA', { tag: ['@login', '@manual'] }, async () => {
    const actualMessage = await loginPage.getLoginStatus();
    expect(actualMessage).toBe('Login failed due to reCAPTCHA');
  });
});
