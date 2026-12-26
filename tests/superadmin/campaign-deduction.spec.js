'use strict';
/**
 * Port of `io.chat360.tests.superadmin.CampaignDeductionTest`.
 *
 * Flow: create + launch a campaign as a normal user  →  open Super-Admin in a separate session
 *       →  find the account  →  wait for the "whatsapp Deduct from Scheduler <campaign>" credit entry
 *       →  verify the deducted amount.
 *
 * Differences worth knowing:
 *  • Selenium opened Super-Admin in a second *tab* of the same browser session, so logging in there
 *    replaced the first user's session. Here Super-Admin gets its own isolated BrowserContext.
 *  • The 3-minute ledger polling loop (while / sleep) is a `waitUntil` with the same budget.
 */
const { test, expect } = require('../../fixtures');
const { CampaignFlow } = require('../../flows/campaign-flow');
const { LoginPage } = require('../../pages/LoginPage');
const { SuperAdminPage } = require('../../pages/SuperAdminPage');
const { BasePage } = require('../../pages/BasePage');
const { FrameworkConstants, TIMEOUTS } = require('../../config/constants');
const { getConfigProperty, getCurrentEnvironment, requireDataProperty } = require('../../config/environment');
const logger = require('../../utils/logger');

test.describe('Campaign Deduction Verification', () => {
  test(
    'Verify that a campaign deduction entry is created and the amount is visible in SuperAdmin',
    { tag: ['@superadmin', '@campaign', '@smoke', '@regression'] },
    async ({ page, browser }) => {
      test.setTimeout(TIMEOUTS.TEST_TIMEOUT + TIMEOUTS.DEDUCTION_LOOKUP_TIMEOUT + 60_000);
      const env = getCurrentEnvironment();

      // ── Step 1-2: login + create and launch a WhatsApp campaign ────────────
      const campaignName = await test.step('Step 1-2: Login and create WhatsApp campaign', async () => {
        const flow = new CampaignFlow(page);
        return flow.createAndLaunchCampaign();
      });
      logger.info("Campaign created successfully | campaignName: '{}'", campaignName);

      // ── Step 3-4: Super-Admin portal (isolated session) ────────────────────
      const adminContext = await browser.newContext({ viewport: { width: 1920, height: 1080 }, ignoreHTTPSErrors: true });
      adminContext.setDefaultTimeout(TIMEOUTS.IMPLICIT_WAIT);
      adminContext.setDefaultNavigationTimeout(TIMEOUTS.EXTRA_LONG_WAIT);
      const adminPage = await adminContext.newPage();
      try {
        await test.step('Step 3-4: Open Super-Admin and log in', async () => {
          const superAdminUrl = getConfigProperty(`${env}.chat360.superadmin.url`);
          const email = requireDataProperty(`${env}.chat360.superadmin.email`);
          const password = requireDataProperty(`${env}.chat360.superadmin.password`);

          await adminPage.goto(superAdminUrl);
          const adminLogin = new LoginPage(adminPage);
          await adminLogin.enterUsername(email);
          await adminLogin.enterPassword(password);
          await adminLogin.clickLogin();

          const target = FrameworkConstants.CHAT360_APP_BASE_URL + FrameworkConstants.SUPERADMIN_PATH;
          try {
            await adminPage.waitForURL(target, { timeout: TIMEOUTS.EXPLICIT_WAIT });
            await adminPage.reload();
            await new BasePage(adminPage).waitForNetworkIdle();
          } catch (_) {
            logger.warn('URL did not change on first login attempt, clicking login again');
            await adminLogin.clickLogin();
            await adminPage.waitForURL(target, { timeout: TIMEOUTS.EXPLICIT_WAIT });
          }
        });

        // ── Step 5: find the account ─────────────────────────────────────────
        const superAdminPage = new SuperAdminPage(adminPage);
        await test.step('Step 5: Search for the account', async () => {
          await superAdminPage.searchAccount(FrameworkConstants.LOGIN_EMAIL);
          await superAdminPage.clickFirstAccountResult();
          await new BasePage(adminPage).waitForNetworkIdle();
          expect(await superAdminPage.isAccountNameDisplayed(), 'Step 5 Failed: Account name cell not visible').toBe(true);
        });

        // ── Step 6-8: credit ledger – wait for the deduction entry ───────────
        await test.step('Step 6: Open account action menu', async () => {
          await superAdminPage.clickActionMenuButton();
        });

        await test.step('Step 7-8: Verify deduction entry in Credit tab (polls up to 3 min)', async () => {
          const entry = await superAdminPage.waitUntil(
            async () => {
              await superAdminPage.clickCreditTab();
              try {
                return await superAdminPage.waitForDeductionEntry(campaignName, TIMEOUTS.MEDIUM_WAIT);
              } catch (_) {
                logger.info('Deduction entry not found yet, toggling tabs and retrying...');
                await superAdminPage.clickGeneralTab().catch(() => {});
                return null;
              }
            },
            {
              timeout: TIMEOUTS.DEDUCTION_LOOKUP_TIMEOUT,
              interval: TIMEOUTS.EXTRA_SMALL_WAIT,
              message: `Step 8 Failed: Deduction entry not found for campaign: ${campaignName}`,
            },
          );
          logger.info("Deduction entry verified | text: '{}'", (await entry.innerText()).trim().slice(0, 200));
        });

        // ── Step 9: amount ───────────────────────────────────────────────────
        await test.step('Step 9: Verify deduction amount', async () => {
          const amount = await superAdminPage.getDeductionAmount(campaignName);
          expect(amount, `Step 9 Failed: Deduction amount cell is empty | campaignName: ${campaignName}`).not.toBe('');
        });
      } finally {
        await adminContext.close();
      }
    },
  );
});
