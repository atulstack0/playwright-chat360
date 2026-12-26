'use strict';
/**
 * Framework self-test – verifies the framework itself (fixtures, BasePage, LoginPage, API layer, utilities)
 * against a local mock server. Not part of the product regression; run with:  npm run test:selftest
 */
const { test, authedTest, expect, useSharedPage } = require('../../fixtures');
const { LoginPage } = require('../../pages/LoginPage');
const { BasePage } = require('../../pages/BasePage');
const { performValidLogin, ensureLoggedIn } = require('../../utils/login-helper');
const { AuthApi, RoomApi } = require('../../api/chat360-api');
const { currentTimePrinter, uniqueTimeStamp, randomPhoneNumber, quoteForXPath, formatDuration } = require('../../utils/helpers');
const logger = require('../../utils/logger');
const { convertTimeFormat } = require('../../utils/time-format');
const { extractOTPFromHtml } = require('../../utils/gmail-otp');
const { escapeCsv } = require('../../utils/execution-logger');
const { getDataProperty, requireDataProperty, toEnvVarName } = require('../../config/environment');
const { VALID_EMAIL, VALID_PASSWORD } = require('./mock-constants');

test.describe('Self-test | Page objects', () => {
  test('LoginPage | valid login resolves to "Login Successful" (redirect, no toast)', async ({ page }) => {
    const loginPage = new LoginPage(page);
    await loginPage.open();
    await loginPage.login(VALID_EMAIL, VALID_PASSWORD);
    expect(await loginPage.getLoginStatus()).toBe('Login Successful');
  });

  test('LoginPage | invalid login surfaces the toast text', async ({ page }) => {
    const loginPage = new LoginPage(page);
    await loginPage.open();
    await loginPage.login(VALID_EMAIL, 'nope');
    expect(await loginPage.getLoginStatus()).toBe('Invalid Credentials.');
  });

  test('LoginPage | inline validation message is returned', async ({ page }) => {
    const loginPage = new LoginPage(page);
    await loginPage.open();
    await loginPage.login('not-an-email', 'x');
    expect(await loginPage.placeHolderValidation()).toBe('Invalid email address');
  });

  test('performValidLogin | full helper succeeds with env credentials', async ({ page }) => {
    await performValidLogin(page);
    await expect(page).toHaveURL(/\/home/);
  });

  test('BasePage | waitForClickable waits for a late element, safeClick falls back to JS click when covered', async ({ page }) => {
    const base = new BasePage(page);
    await base.goto(`${process.env.CHAT360_URL}/playground`);

    const late = await base.waitForClickable('//button[@id="late"]');
    await expect(late).toBeVisible();

    await base.safeClick('#covered', { timeout: 1500 }); // overlay intercepts -> JS fallback
    await expect(page.locator('#count')).toHaveText('1');

    // Non-interception failures (e.g. disabled button) must NOT fall back to a forced JS click
    await expect(base.safeClick('#disabled', { timeout: 500 })).rejects.toThrow();

    // A normal non-CAPTCHA dialog must NOT trigger checkForCaptcha skip
    await base.checkForCaptcha();
  });

  test('BasePage | el() returns the first match (Selenium findElement semantics), all() returns every match', async ({ page }) => {
    const base = new BasePage(page);
    await base.goto(`${process.env.CHAT360_URL}/login`);
    expect(await base.all('//input').count()).toBe(2);
    await expect(base.el('//input')).toHaveAttribute('name', 'email'); // would throw (strict mode) without .first()
  });

  test('BasePage | waitUntil polls until truthy, and times out with a helpful message', async ({ page }) => {
    const base = new BasePage(page);
    let calls = 0;
    await base.waitUntil(() => ++calls >= 3, { timeout: 3000, interval: 50 });
    expect(calls).toBe(3);
    await expect(base.waitUntil(() => false, { timeout: 200, interval: 50, message: 'never true' })).rejects.toThrow(/never true/);
  });
});

test.describe('Self-test | Fixtures', () => {
  authedTest('authedTest | page starts authenticated (storageState reused, no login form)', async ({ page }) => {
    await page.goto(`${process.env.CHAT360_URL}/home`);
    await expect(page.getByRole('heading', { name: 'Mock Home' })).toBeVisible();
    await ensureLoggedIn(page); // no-op
    await expect(page).toHaveURL(/\/home/);
  });

  test('ensureLoggedIn | logs in when the session is missing', async ({ page }) => {
    await ensureLoggedIn(page);
    await expect(page).toHaveURL(/\/home/);
  });

  test.describe('useSharedPage (serial chain)', () => {
    test.describe.configure({ mode: 'serial' });
    const session = useSharedPage();

    test('step 1 – log in and write state', async () => {
      await performValidLogin(session.page);
      await session.page.evaluate(() => localStorage.setItem('marker', 'step-1'));
    });

    test('step 2 – same browser session: state is still there, new tab becomes active', async () => {
      expect(await session.page.evaluate(() => localStorage.getItem('marker'))).toBe('step-1');
      const first = session.page;
      const tab = await session.openNewTab();
      await tab.goto(`${process.env.CHAT360_URL}/home`);
      expect(session.page).toBe(tab); // activated
      await expect(tab.getByRole('heading', { name: 'Mock Home' })).toBeVisible(); // cookie/localStorage shared
      expect(session.tabs).toHaveLength(2);
      await session.switchTo(first);
      expect(session.page).toBe(first);
    });
  });
});

test.describe('Self-test | API layer', () => {
  test('AuthApi.login stores tokens in the TestContext', async ({ request, testContext }) => {
    await AuthApi.login(request, testContext, VALID_EMAIL, VALID_PASSWORD);
    expect(testContext.accessToken).toBe('access-token');
    expect(testContext.userEmail).toBe(VALID_EMAIL);
    expect(testContext.userId).toBe(7);
  });

  test('AuthApi.login throws a descriptive error on 401', async ({ request, testContext }) => {
    await expect(AuthApi.login(request, testContext, VALID_EMAIL, 'bad')).rejects.toThrow(/Auth API failed\. Status: 401/);
  });

  test('RoomApi.createRoom posts a WhatsApp webhook payload and returns the room id', async ({ request, testContext }) => {
    const result = await RoomApi.createRoom(request, testContext, { fromNumber: '911234567890', toNumber: '917391074276', phoneNumberId: '964980146690017', message: 'hi' });
    expect(result.roomId).toBe('room-123');
    expect(testContext.endUserNumber).toBe('911234567890');

    const sent = await (await request.get(`${process.env.CHAT360_URL}/__last-webhook`)).json();
    const message = sent.entry[0].changes[0].value;
    expect(message.metadata).toEqual({ display_phone_number: '917391074276', phone_number_id: '964980146690017' });
    expect(message.messages[0]).toMatchObject({ from: '911234567890', type: 'text', text: { body: 'hi' } });
  });
});

test.describe('Self-test | Utilities', () => {
  test('currentTimePrinter matches dd_MM_yyyy_hh_mma', () => {
    expect(currentTimePrinter(new Date(2025, 8, 12, 11, 16))).toBe('12_09_2025_11_16am');
    expect(currentTimePrinter(new Date(2025, 8, 12, 0, 5))).toBe('12_09_2025_12_05am');
    expect(currentTimePrinter(new Date(2025, 8, 12, 15, 45))).toBe('12_09_2025_03_45pm');
  });

  test('convertTimeFormat (MoEngage)', () => {
    expect(convertTimeFormat('2025-09-12 11:16:25')).toBe('12 Sep 2025, 11:16 AM');
    expect(convertTimeFormat('2025-01-05 00:07:00')).toBe('5 Jan 2025, 12:07 AM');
    expect(() => convertTimeFormat('12/09/2025')).toThrow();
  });

  test('extractOTPFromHtml finds the first standalone 6-digit code', () => {
    expect(extractOTPFromHtml('<html><style>p{}</style><p>Your OTP is <b>482913</b>. Ref 1234567</p></html>')).toBe('482913');
    expect(extractOTPFromHtml('<p>nothing here</p>')).toBeNull();
  });

  test('CSV escaping / XPath quoting / duration formatting', () => {
    expect(escapeCsv('a,b')).toBe('"a,b"');
    expect(escapeCsv('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsv(null)).toBe('');
    expect(quoteForXPath("it's")).toBe('"it\'s"');
    expect(formatDuration(65_000)).toBe('1m 5s');
    expect(formatDuration(42_000)).toBe('42s');
  });

  test('randomPhoneNumber, uniqueTimeStamp, and logger.step error propagation', async () => {
    for (let i = 0; i < 20; i += 1) {
      expect(randomPhoneNumber()).toMatch(/^91[6-9]\d{9}$/);
    }
    expect(uniqueTimeStamp(new Date(2025, 8, 12, 11, 16, 4))).toBe('12_09_2025_11_16_04am');

    let runs = 0;
    await expect(
      logger.step('throws once mentioning test.step()', async () => {
        runs += 1;
        throw new Error('boom outside of the test test.step()');
      }),
    ).rejects.toThrow(/boom/);
    expect(runs).toBe(1);
  });

  test('data properties resolve from env vars and fail fast when required ones are missing', () => {
    expect(toEnvVarName('production.chat360.superadmin.email')).toBe('PRODUCTION_CHAT360_SUPERADMIN_EMAIL');
    expect(getDataProperty('chat360.atac.email')).toBe(VALID_EMAIL);
    expect(getDataProperty('does.not.exist', 'fallback')).toBe('fallback');
    expect(() => requireDataProperty('does.not.exist')).toThrow(/DOES_NOT_EXIST/);
  });
});
