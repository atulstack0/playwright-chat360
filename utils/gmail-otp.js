'use strict';
/**
 * GmailOTPReader – port of `io.chat360.utils.GmailOTPReader`.
 *
 * Reads the most recent MoEngage OTP e-mail through the Gmail API.
 *
 * Differences from the Java version (deliberate):
 *   • No interactive OAuth consent / LocalServerReceiver / `tokens/StoredCredential` file.
 *     Credentials are supplied through GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET /
 *     GMAIL_REFRESH_TOKEN, which works unattended in CI.
 *   • `googleapis` is an *optional* dependency and is lazy-loaded – suites that do not
 *     need an OTP don't pay for it.
 *   • The e-mail is polled until it arrives (default 60 s) instead of reading whatever
 *     happens to be the latest message at that moment.
 */
const { getDataProperty } = require('../config/environment');
const logger = require('./logger');
const { sleep } = require('./helpers');

const GMAIL_QUERY = 'from:login@moengage.com subject:OTP';
const OTP_REGEX = /\b\d{6}\b/;

function stripHtml(html) {
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** GmailOTPReader.extractOTPFromHtml – first standalone 6-digit number */
function extractOTPFromHtml(htmlBody) {
  const match = OTP_REGEX.exec(stripHtml(htmlBody || ''));
  return match ? match[0] : null;
}

function decodePart(data) {
  return Buffer.from(data, 'base64url').toString('utf8');
}

/** Walks the MIME tree: prefers text/plain, falls back to text/html */
function extractEmailBody(payload) {
  if (!payload) return '';
  if (payload.parts && payload.parts.length) {
    const plain = payload.parts.find((p) => p.mimeType === 'text/plain' && p.body && p.body.data);
    if (plain) return decodePart(plain.body.data);
    for (const part of payload.parts) {
      const nested = extractEmailBody(part);
      if (nested) return nested;
    }
    return '';
  }
  return payload.body && payload.body.data ? decodePart(payload.body.data) : '';
}

function createGmailClient() {
  let google;
  try {
    ({ google } = require('googleapis'));
  } catch (_) {
    throw new Error('The optional dependency "googleapis" is not installed. Run: npm install googleapis');
  }
  const clientId = getDataProperty('gmail.client.id');
  const clientSecret = getDataProperty('gmail.client.secret');
  const refreshToken = getDataProperty('gmail.refresh.token');
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('Gmail OTP reader needs GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET and GMAIL_REFRESH_TOKEN.');
  }
  const auth = new google.auth.OAuth2(clientId, clientSecret);
  auth.setCredentials({ refresh_token: refreshToken });
  return google.gmail({ version: 'v1', auth });
}

/**
 * @param {{timeoutMs?: number, pollMs?: number, newerThan?: number}} options
 *        newerThan – epoch ms; ignore e-mails older than this (avoids using a stale OTP)
 * @returns {Promise<string|null>} the OTP, or null if nothing arrived in time
 */
async function getLatestOTP({ timeoutMs = 60_000, pollMs = 3_000, newerThan = 0 } = {}) {
  const gmail = createGmailClient();
  const deadline = Date.now() + timeoutMs;
  do {
    const list = await gmail.users.messages.list({ userId: 'me', q: GMAIL_QUERY, maxResults: 5 });
    for (const { id } of list.data.messages || []) {
      const message = await gmail.users.messages.get({ userId: 'me', id, format: 'full' });
      if (Number(message.data.internalDate) < newerThan) continue;
      const otp = extractOTPFromHtml(extractEmailBody(message.data.payload));
      if (otp) {
        logger.info('OTP found in message {}', id);
        return otp;
      }
    }
    logger.debug('OTP e-mail not found yet – retrying in {} ms', pollMs);
    await sleep(pollMs);
  } while (Date.now() < deadline);
  return null;
}

module.exports = { getLatestOTP, extractOTPFromHtml, extractEmailBody };
