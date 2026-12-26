'use strict';
/**
 * Pure (browser independent) helpers – the static, non-WebDriver part of
 * `io.chat360.utils.helpers.Helper`. Browser interactions moved to pages/BasePage.js.
 */
const crypto = require('crypto');

const pad = (n, len = 2) => String(n).padStart(len, '0');

/**
 * Helper.CurrentTimePrinter() – "dd_MM_yyyy_hh_mma" in lower-case, e.g. 12_09_2025_11_16am
 * (used to make template / campaign names unique).
 */
function currentTimePrinter(date = new Date()) {
  const h24 = date.getHours();
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const suffix = h24 >= 12 ? 'pm' : 'am';
  return `${pad(date.getDate())}_${pad(date.getMonth() + 1)}_${date.getFullYear()}_${pad(h12)}_${pad(date.getMinutes())}${suffix}`;
}

/** Second-resolution timestamp for unique entity names (avoids same-minute collisions on retries). */
function uniqueTimeStamp(date = new Date()) {
  const h24 = date.getHours();
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const suffix = h24 >= 12 ? 'pm' : 'am';
  return `${pad(date.getDate())}_${pad(date.getMonth() + 1)}_${date.getFullYear()}_${pad(h12)}_${pad(date.getMinutes())}_${pad(date.getSeconds())}${suffix}`;
}

/** Helper.randomMessageId() – 20 hex chars */
function randomMessageId() {
  return crypto.randomUUID().replace(/-/g, '').substring(0, 20);
}

/** Helper.randomPhoneNumber() – "91" + valid 10-digit Indian mobile number (starts with 6-9). */
function randomPhoneNumber() {
  return '91' + Math.floor(Math.random() * 4_000_000_000 + 6_000_000_000);
}

/** Helper.currentTimestamp() – epoch seconds as string */
function currentTimestamp() {
  return String(Math.floor(Date.now() / 1000));
}

/** Helper.generateUniqueString(prefix) */
function generateUniqueString(prefix) {
  return `${prefix}_${Date.now()}`;
}

function randomAlphabetic(length) {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  return Array.from({ length }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

function randomNumeric(length) {
  return Array.from({ length }, () => Math.floor(Math.random() * 10)).join('');
}

/** Formats a millisecond duration like BaseTest.formatDuration -> "1m 5s" | "42s" */
function formatDuration(ms) {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
}

/** Safe XPath string literal (handles values that contain quotes) – port of DeleteTemplate.quoteForXPath */
function quoteForXPath(text) {
  if (!text.includes("'")) return `'${text}'`;
  if (!text.includes('"')) return `"${text}"`;
  return `concat(${text.split("'").map((p) => `'${p}'`).join(`, "'", `)})`;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = {
  currentTimePrinter,
  uniqueTimeStamp,
  randomMessageId,
  randomPhoneNumber,
  currentTimestamp,
  generateUniqueString,
  randomAlphabetic,
  randomNumeric,
  formatDuration,
  quoteForXPath,
  sleep,
};
