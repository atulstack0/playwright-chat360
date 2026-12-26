'use strict';
/**
 * ConfigReader – port of `io.chat360.utils.config.ConfigReader`.
 *
 * Selenium needed two property files:
 *   • `config.properties`  – checked into the repo (URLs, paths, numbers)
 *   • `data.properties`    – kept OUTSIDE the repo (credentials)  e.g. C:\data.properties
 *
 * Here:
 *   • `config.properties` values are inlined below, with identical keys, so
 *     `getConfigProperty('staging.url')` works exactly like the Java version.
 *   • `data.properties` values are resolved, in this order, from
 *        1. process.env  (key upper-cased, non-alphanumerics -> "_")
 *        2. a properties file referenced by DATA_FILE (default: C:\data.properties)
 *        3. the optional default passed to getDataProperty()
 *     which lets the same suite run locally (.env / C:\data.properties) and in CI (secrets).
 */
const fs = require('fs');
const path = require('path');

// Load .env early so this module also works when imported outside of playwright.config.js
try {
  require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
} catch (_) {
  /* dotenv is a devDependency – ignore if missing in production images */
}

/** Verbatim copy of src/test/resources/config.properties (secrets excluded). */
const CONFIG_PROPERTIES = Object.freeze({
  // MoEngage
  'moengage.url': 'https://dashboard-01.moengage.com/v4/#/auth',
  'moengage.campaign_one-time_url': 'https://dashboard-01.moengage.com/v4/#/create/whatsapp/one-time',
  'moengage.all_campaign_url': 'https://dashboard-01.moengage.com/v4/#/campaigns/all',

  // Chat360 staging
  'staging.url': 'https://staging.chat360.io',
  'staging.chat360.url': 'https://staging.chat360.io',
  'staging.chat360.login.url': 'https://staging.chat360.io/login',
  'staging.chat360.homepage.url': 'https://staging.chat360.io/home',
  'staging.chat360.campaign.url': 'https://staging.chat360.io/campaigns',
  'staging.chat360.superadmin.url': 'https://staging.chat360.io/superadmin',
  'staging.chat360.whatsapp_templete.url': 'https://staging.chat360.io/campaign?active-tab=template&type=whatsapp',
  'staging.chat360.sales.business.number': '919699726148',
  'staging.chat360.sales.phone.number.id': '580651818461379',
  'staging.chat360.atul.business.number': '917391074278',
  'staging.chat360.atul.phone.number.id': '928669526994243',
  'staging.chat360.my_whatsapp_contact_name': ' Atul Patil',
  'staging.chat360.testing_whatsapp_contact_name1': ' Staging Test num +919699726148',
  'staging.chat360.testing_whatsapp_contact_name2': ' Production Testing Number +918799952622',
  'staging.chat360.testing_whatsapp_contact_name3': ' Staging Atul Test Number +919226514716',
  'staging.chat360.testing_whatsapp_contact_name4': ' Prod UAT Testing Number +919209402166',
  'staging.chat360.sales.agent.name': ' Agent Atul Patil',
  'staging.chat360.atul.agent.name': ' stage Agent Atul Patil',

  // Chat360 production
  'production.url': 'https://app.chat360.io',
  'production.chat360.url': 'https://app.chat360.io',
  'production.chat360.login.url': 'https://app.chat360.io/login',
  'production.chat360.homepage.url': 'https://app.chat360.io/home',
  'production.chat360.campaign.url': 'https://app.chat360.io/campaigns',
  'production.chat360.superadmin.url': 'https://app.chat360.io/superadmin',
  'production.chat360.whatsapp_templete.url': 'https://app.chat360.io/campaign?active-tab=template&type=whatsapp',
  // NOTE: 918799952622 / 270636346143998 is NOT supported for live-chat room creation (kept out on purpose)
  'production.chat360.sales.business.number': '917391067152',
  'production.chat360.sales.phone.number.id': '834005839794706',
  'production.chat360.atul.business.number': '917391074278',
  'production.chat360.atul.phone.number.id': '928669526994243',
  'production.chat360.my_whatsapp_contact_name': ' Atul Patil',
  'production.chat360.sales.agent.name': ' Atul the agent',
  'production.chat360.atul.agent.name': ' PROD Agent Atul',

  // Generic
  'login.path': '/login',
  'campaign.template.whatsapp.path': '/campaign?active-tab=template&type=whatsapp',
  browser: 'chrome',
  'default.wait': '20',
  'extent.report.title': 'Chat360 Automation Report',
});

const VALID_ENVIRONMENTS = ['staging', 'production'];
const DEFAULT_ENVIRONMENT = 'production'; // FrameworkConstants.ENVIRONMENT

/** `-Denv=staging`  ->  `ENV=staging` */
function getCurrentEnvironment() {
  const env = String(process.env.ENV || DEFAULT_ENVIRONMENT).trim().toLowerCase();
  if (!VALID_ENVIRONMENTS.includes(env)) {
    throw new Error(`Unknown ENV "${env}". Expected one of: ${VALID_ENVIRONMENTS.join(', ')}`);
  }
  return env;
}

/** Reads a key from config.properties (values are trimmed, like java.util.Properties). */
function getConfigProperty(key) {
  const value = CONFIG_PROPERTIES[key];
  return value === undefined ? undefined : String(value).trim();
}

// ── data.properties handling ────────────────────────────────────────────────
const DEFAULT_DATA_FILE = 'C:\\data.properties';
let loadedDataFile = null;
let fileProps = null;
function loadDataFile() {
  const file = process.env.DATA_FILE || DEFAULT_DATA_FILE;
  if (fileProps && loadedDataFile === file) return fileProps;
  loadedDataFile = file;
  fileProps = {};
  if (file && fs.existsSync(file)) {
    for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#') || line.startsWith('!') || !line.includes('=')) continue;
      const idx = line.indexOf('=');
      fileProps[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
  }
  return fileProps;
}

/** chat360.atac.email -> CHAT360_ATAC_EMAIL */
function toEnvVarName(key) {
  return key.toUpperCase().replace(/[^A-Z0-9]/g, '_');
}

function readEnvProperty(key) {
  const fromEnv = process.env[toEnvVarName(key)];
  return fromEnv !== undefined && fromEnv !== '' ? fromEnv : undefined;
}

function readFileProperty(key) {
  if (process.env.SELFTEST === 'true' && !process.env.DATA_FILE) return undefined;
  const fromFile = loadDataFile()[key];
  return fromFile !== undefined && fromFile !== '' ? fromFile : undefined;
}

/**
 * Reads a "data.properties" value (credentials & friends), checking `.env` / process.env
 * first and falling back to DATA_FILE (default: C:\data.properties).
 * Per-environment keys (e.g. production.chat360.superadmin.email) resolve to
 * PRODUCTION_CHAT360_SUPERADMIN_EMAIL.
 */
function getDataProperty(key, defaultValue) {
  return readEnvProperty(key) ?? readFileProperty(key) ?? defaultValue;
}

/** Same as getDataProperty, but fails fast with an actionable message (replaces the Java NPE). */
function requireDataProperty(key) {
  const value = getDataProperty(key);
  if (value === undefined) {
    const file = process.env.DATA_FILE || DEFAULT_DATA_FILE;
    throw new Error(
      `Missing required data property "${key}". Set env var ${toEnvVarName(key)} ` +
        `in .env or provide it in ${file}.`,
    );
  }
  return value;
}

/**
 * Resolves a required data property across candidate keys: checks `.env` / process.env for
 * every candidate before falling back to DATA_FILE (default: C:\data.properties).
 */
function requireDataPropertyAny(keys) {
  const list = Array.isArray(keys) ? keys : [keys];
  for (const key of list) {
    const value = readEnvProperty(key);
    if (value !== undefined) return value;
  }
  for (const key of list) {
    const value = readFileProperty(key);
    if (value !== undefined) return value;
  }
  const file = process.env.DATA_FILE || DEFAULT_DATA_FILE;
  throw new Error(
    `Missing required data property (${list.map((k) => `"${k}"`).join(' or ')}). ` +
      `Set ${list.map(toEnvVarName).join(' or ')} in .env or provide it in ${file}.`,
  );
}

/** Convenience: base URL for the active environment. */
function getBaseUrl() {
  const url = getDataProperty('chat360.url') || getConfigProperty(`${getCurrentEnvironment()}.url`) || '';
  return url.replace(/\/+$/, '');
}

module.exports = {
  CONFIG_PROPERTIES,
  DEFAULT_DATA_FILE,
  getCurrentEnvironment,
  getConfigProperty,
  getDataProperty,
  requireDataProperty,
  requireDataPropertyAny,
  getBaseUrl,
  toEnvVarName,
};
