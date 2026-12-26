'use strict';
/**
 * Port of `io.chat360.tests.whatsapp.WhatsappLogin` (WhatsApp Web message sending).
 *
 *  • Chrome `user-data-dir` profile + `taskkill /F /IM chrome.exe`  ->  chromium.launchPersistentContext(profileDir)
 *    (a persistent context is isolated from the user's normal Chrome, so killing every chrome.exe is NOT needed)
 *  • @DataProvider(contactsData)                                     ->  loop over the same contact list
 *  • dependsOnMethods="loginAndPersistSession"                       ->  serial mode
 *  • typing char-by-char with a 5 ms delay                           ->  locator.pressSequentially({ delay: 5 })
 *
 * First run is interactive: scan the QR code once; the session is stored in ./whatsapp-profile.
 * Tagged @whatsapp – excluded from the overall run:  npm run test:whatsapp
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('@playwright/test');
const { test, expect } = require('../../fixtures');
const { whatsappData } = require('../../data/campaign.data');
const { getConfigProperty, getCurrentEnvironment, getDataProperty } = require('../../config/environment');
const { TIMEOUTS } = require('../../config/constants');
const { quoteForXPath } = require('../../utils/helpers');
const logger = require('../../utils/logger');

const PROFILE_DIR = path.resolve(__dirname, '..', '..', whatsappData.profileDirName);
const LOGGED_IN_MARKER = "//*[contains(text(),'Download WhatsApp for Windows')]";

/** data.properties first, then config.properties (value is trimmed like java.util.Properties). */
function contactName(key) {
  const env = getCurrentEnvironment();
  const value = getDataProperty(`chat360.${key}`) ?? getConfigProperty(`${env}.chat360.${key}`);
  return value ? value.trim() : undefined;
}

function buildContacts() {
  const env = getCurrentEnvironment();
  const message = `Test alert: Message successfully sent from the ${env} environment using WhatsApp automation.`;
  return [
    'my_whatsapp_contact_name',
    'testing_whatsapp_contact_name1',
    'testing_whatsapp_contact_name2',
    'testing_whatsapp_contact_name3',
    'testing_whatsapp_contact_name4',
  ]
    .map(contactName)
    .filter(Boolean) // not every environment defines all five contacts
    .map((name) => ({ contactName: name, message }));
}

test.describe('WhatsApp Web', () => {
  test.describe.configure({ mode: 'serial', timeout: 3 * 60_000 });

  let context;
  let page;

  test.beforeAll(async () => {
    fs.mkdirSync(PROFILE_DIR, { recursive: true });
    logger.info('Profile path: {}', PROFILE_DIR);
    context = await chromium.launchPersistentContext(PROFILE_DIR, {
      channel: process.env.BROWSER_CHANNEL || undefined,
      headless: false, // WhatsApp Web blocks headless browsers & needs the QR scan on first run
      viewport: { width: 1920, height: 1080 },
      args: ['--disable-notifications', '--disable-infobars'],
    });
    page = context.pages()[0] || (await context.newPage());
  });

  test.afterAll(async () => {
    // Closing the context flushes the profile – the session stays stored for the next run
    await context?.close();
    logger.info('Browser closed. Session remains stored in profile.');
  });

  test('WhatsApp | Login and persist session', { tag: ['@whatsapp'] }, async () => {
    logger.info('Opening WhatsApp Web...');
    await page.goto(whatsappData.url);

    const loggedIn = page.locator(`xpath=${LOGGED_IN_MARKER}`).first();
    const alreadyLoggedIn = await loggedIn.waitFor({ state: 'visible', timeout: TIMEOUTS.LONG_WAIT }).then(() => true).catch(() => false);

    if (alreadyLoggedIn) {
      logger.info('Already logged in (session reused).');
    } else {
      logger.error('Not logged in yet. Please scan the QR code.');
      await expect(loggedIn, 'Login timed out or QR code was not scanned').toBeVisible({ timeout: 120_000 });
    }
  });

  for (const { contactName: name, message } of buildContacts()) {
    test(`WhatsApp | Send message to ${name}`, { tag: ['@whatsapp'] }, async () => {
      // 1. search the contact
      const searchBox = page.locator("xpath=//div[@contenteditable='true' and @data-tab='3']").first();
      await searchBox.waitFor({ state: 'visible' });
      await searchBox.fill(name);

      // 2. open the chat – first matching strategy wins (same fallback order as Selenium)
      const qName = quoteForXPath(name);
      const contact = page
        .locator(`xpath=//span[@title=${qName}]`)
        .or(page.locator(`xpath=//div[contains(@title,${qName})]`))
        .or(page.locator(`xpath=//span[contains(text(),${qName})]`))
        .first();
      await expect(contact, `[ERROR] Contact '${name}' not found.`).toBeVisible();
      await contact.click();
      logger.info('Opened chat with: {}', name);

      // 3. header must show the contact name
      const header = page.locator("xpath=//div[@title='Profile details']/.. //div[2]//span").filter({ hasText: name }).first();
      await expect(header, 'Chat header mismatch for contact.').toBeVisible();

      // 4. type the message (message-box markup changes often -> several candidates)
      const messageBox = page
        .locator(`xpath=//div[@aria-label=${quoteForXPath(`Type to ${name}`)}]`)
        .or(page.locator("xpath=//div[@title='Type a message']"))
        .or(page.locator("xpath=//div[@contenteditable='true' and @data-tab='10']"))
        .or(page.locator("xpath=//div[@role='textbox']"))
        .first();
      await expect(messageBox, 'Message input box not found!').toBeVisible();
      await messageBox.pressSequentially(message, { delay: 5 });
      logger.info('Typed message: {}', message);

      // 5. send
      const sendButton = page
        .locator("xpath=(//span[@data-icon='wds-ic-send-filled'])[1]")
        .or(page.locator("xpath=//button[@aria-label='Send']"))
        .or(page.locator("xpath=//span[@data-icon='send']"))
        .first();
      await expect(sendButton, 'Send button not found!').toBeVisible({ timeout: TIMEOUTS.SMALL_WAIT });
      await sendButton.click();
      await expect(sendButton, 'Send button should hide after message dispatch').toBeHidden({ timeout: TIMEOUTS.MEDIUM_WAIT });
      const sentBubble = page.locator(`xpath=//*[contains(text(),${quoteForXPath(message)})]`).last();
      await expect(sentBubble, `Sent message did not appear in chat with '${name}'`).toBeVisible({ timeout: TIMEOUTS.MEDIUM_WAIT });
      logger.info('Message sent and verified for {}', name);
    });
  }
});
