'use strict';
/**
 * FrameworkConstants – port of `io.chat360.utils.constants.FrameworkConstants`.
 *
 * Everything that was a `static final` in Java lives here. Time values are
 * expressed in MILLISECONDS (Playwright's unit) instead of `java.time.Duration`.
 *
 * Credentials are exposed as *getters* so that merely loading this module (for
 * example while Playwright lists tests) never fails when secrets are absent –
 * they are only required when a test actually reads them.
 */
const {
  getBaseUrl,
  getDataProperty,
  requireDataPropertyAny,
  getCurrentEnvironment,
  getConfigProperty,
} = require('./environment');

const SECOND = 1000;

/** Selenium Duration constants -> milliseconds */
const TIMEOUTS = Object.freeze({
  EXTRA_SMALL_WAIT: 2 * SECOND,
  SMALL_WAIT: 5 * SECOND,
  MEDIUM_WAIT: 10 * SECOND,
  LONG_WAIT: 20 * SECOND,
  EXTRA_LONG_WAIT: 60 * SECOND,

  /** Implicit/explicit waits are replaced by Playwright auto-waiting; this is the shared default. */
  IMPLICIT_WAIT: 20 * SECOND,
  EXPLICIT_WAIT: 20 * SECOND,

  /** FluentWait */
  FLUENT_WAIT_TIMEOUT: 30 * SECOND,
  FLUENT_WAIT_POLLING: 2 * SECOND,

  /** Template approval polling (optimised for faster execution) */
  TEMPLATE_APPROVAL_TIMEOUT: 60 * SECOND,
  TEMPLATE_APPROVAL_POLLING: 5 * SECOND,

  /** Super-admin credit-ledger polling window (was 180000 ms literal in the test) */
  DEDUCTION_LOOKUP_TIMEOUT: 180 * SECOND,

  /** Whole-test budget for long end-to-end flows */
  TEST_TIMEOUT: 5 * 60 * SECOND,
});

const PATHS = Object.freeze({
  WEBHOOK_CREATE_PATH: '/webhook/whatsapp/Chat360WhatsappView',
  LIVE_CHATS_PATH: '/live-chats',
  CAMPAIGN_PATH: '/campaign?active-tab=template&type=whatsapp',
  SUPERADMIN_PATH: '/superadmin/admins',
  URL_KEY_SUFFIX: '.url',
  SCREENSHOT_DIR_NAME: 'screenshots',
  EXECUTION_LOG_DIR: 'test-output/execution-logs',
});

/** Centralised locators that are shared between pages (kept as XPath for 1:1 parity with Selenium). */
const COMMON_LOCATORS = Object.freeze({
  RECAPTCHA_XPATH: "//div[contains(@class, 'g-recaptcha')]",
  ERROR_MSG_XPATH:
    "//div[contains(@class, 'mantine-InputWrapper-error')] | //p[@class='ml-2.5 mt-1 text-xs text-red-500']",
  MARKETING_OVERLAY_CLOSE_XPATH:
    "//button[text()='Close'] | //button[.//div[text()='Close']] | //button[contains(.,'Close')]",
});

const MESSAGES = Object.freeze({
  LOGIN_SUCCESS_MSG: 'Login Successful',
});

/** Pre-approved business number UUIDs the campaign page may auto-select (from CampaignPage.java). */
const KNOWN_BUSINESS_NUMBER_IDS = Object.freeze([
  '07caeb0e-9bbb-4276-ae0b-fb446207dd45', // 919699726148
  '891dd53e-459f-420e-8100-9a4c94b426d3', // 919119245334
  '652c355e-8daf-4902-9418-763702ed698b', // 918799952622
  '195ab50c-4547-49ce-8fb8-be1f85cd28c9', // 917391074276
  'bf5e64b5-9f47-42e4-b085-d4f19d25ab65', // 917391074278 (staging)
  '599169c0-3493-4379-8466-259ba0693ba5', // 917391074278 (prod atac)
]);

const TEMPLATE_DEFAULTS = Object.freeze({
  DEFAULT_TEMPLATE_NAME: 'automation_campaign_marketing_image_template',
  MARKETING_TEMPLATE_MSG:
    'Hi {{1}},\n\n' +
    'Your account update is in progress.\n' +
    'Reference ID: {{2}}\n' +
    'Current Status: Processing\n' +
    'You will be notified once the update is completed.\n' +
    'If you did not initiate this request, please contact our support team immediately.',
    
  UTILITY_TEMPLATE_MSG:
    'Hi {{1}},\n' +
    'Your Bajaj Life policy 007:\n' +
    'Premium: 0rs\n' +
    'Due: {{2}}\n' +
    'Your cover stays active till 27 Jan 2027.\n' +
    'Tap Pay Premium to renew.\n' +
    'Bajaj Life never asks for your OTP, PIN or password. Please ignore this message if you have already paid.\n' +
    'Pay Premium Now\n' +
    'If this wasnt you, relax - its just our QA bots doing their thing.',

  AUTH_TEMPLATE_MSG:
    'Hi {{1}}, \n' +
    'Your top-secret code is: **{{2}}**\n\n' +
    "Don't worry, this is just a test - no doors will actually open.\n\n" +
    "If you didn't request this, it's probably our automation robot doing a little cha-cha \n" +
    'No action needed.  ',
});

/**
 * Environment-dependent values. Declared as getters so that they are resolved lazily.
 * (Java evaluated them eagerly in static initialisers.)
 */
const FrameworkConstants = {
  ...TIMEOUTS,
  ...PATHS,
  ...COMMON_LOCATORS,
  ...MESSAGES,
  ...TEMPLATE_DEFAULTS,
  KNOWN_BUSINESS_NUMBER_IDS,
  TIMEOUTS,

  get ENVIRONMENT() {
    return getCurrentEnvironment();
  },
  get SLACK_NOTIFICATION_ENABLED() {
    return String(process.env.SLACK_NOTIFICATION_ENABLED || 'false').trim().toLowerCase() === 'true';
  },

  /** `chat360.url` data property – falls back to the URL of the selected environment (trailing slash stripped). */
  get CHAT360_APP_BASE_URL() {
    return getBaseUrl();
  },

  // Login credentials: check .env / process.env first, then fall back to C:\data.properties
  // (supports both unprefixed `chat360.atac.*` and `<env>.chat360.atac.*` keys).
  get LOGIN_EMAIL() {
    return requireDataPropertyAny(['chat360.atac.email', `${getCurrentEnvironment()}.chat360.atac.email`]);
  },
  get LOGIN_PASSWORD() {
    return requireDataPropertyAny(['chat360.atac.password', `${getCurrentEnvironment()}.chat360.atac.password`]);
  },

  // Business number / phone-number-id / agent
  get BUSINESS_NUMBER() {
    return (
      getDataProperty('chat360.atul.business.number') ||
      getConfigProperty(`${getCurrentEnvironment()}.chat360.atul.business.number`)
    );
  },
  get BUSINESS_ID() {
    return (
      getDataProperty('chat360.atul.phone.number.id') ||
      getConfigProperty(`${getCurrentEnvironment()}.chat360.atul.phone.number.id`)
    );
  },
  get AGENT_NAME() {
    return (
      getDataProperty('chat360.atul.agent.name') ||
      (getConfigProperty(`${getCurrentEnvironment()}.chat360.atul.agent.name`) || '').trim()
    );
  },
};

module.exports = { FrameworkConstants, TIMEOUTS, PATHS, MESSAGES, COMMON_LOCATORS, KNOWN_BUSINESS_NUMBER_IDS };
