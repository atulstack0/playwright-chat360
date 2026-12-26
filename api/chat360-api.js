'use strict';
/**
 * API layer – port of `io.chat360.api.*` (Rest-Assured -> Playwright APIRequestContext).
 *
 *   GenerateAccessTokenAPI  ->  AuthApi.login
 *   RoomCreateAPI           ->  RoomApi.createRoom   (simulates an inbound WhatsApp message webhook)
 *   RoomResolveAPI          ->  RoomApi.resolveRoom
 *
 * `request` is Playwright's built-in `request` fixture (no browser, very fast).
 *
 * Security note: the Java RoomResolveAPI contained a hard-coded Bearer token. Here the token
 * comes from the login API (or CHAT360_ACCESS_TOKEN) – never from source control.
 */
const { FrameworkConstants } = require('../config/constants');
const { getDataProperty } = require('../config/environment');
const logger = require('../utils/logger');
const { randomMessageId, randomPhoneNumber, currentTimestamp } = require('../utils/helpers');

async function assertOk(response, what) {
  if (!response.ok()) {
    throw new Error(`${what} failed. Status: ${response.status()}, Body: ${await response.text()}`);
  }
}

const AuthApi = {
  /** POST /api/auth/login – stores tokens in the supplied TestContext. */
  async login(request, ctx, email, password) {
    const response = await request.post(`${FrameworkConstants.CHAT360_APP_BASE_URL}/api/auth/login`, {
      headers: { 'Content-Type': 'application/json' },
      data: { email, password },
    });
    await assertOk(response, 'Auth API');
    const body = await response.json();
    logger.debug('Auth API Response keys: {}', Object.keys(body));

    ctx.authResponseBody = JSON.stringify(body);
    ctx.accessToken = body.access;
    ctx.refreshToken = body.refresh;
    ctx.userJson = body.user ? JSON.stringify(body.user) : null;
    ctx.userId = body.user && body.user.id !== undefined ? body.user.id : null;
    ctx.userEmail = body.user && body.user.email;
    logger.info('Stored auth response for user: {}', ctx.userEmail);
    return ctx;
  },

  async loginAndGetAccess(request, ctx, email, password) {
    return (await AuthApi.login(request, ctx, email, password)).accessToken;
  },
};

const RoomApi = {
  /**
   * Creates a live-chat room by posting a WhatsApp "incoming message" webhook.
   * @param {object} [options]
   * @param {string} [options.fromNumber]     end-user number (random if omitted)
   * @param {string} [options.toNumber]       business display number  (default: BUSINESS_NUMBER)
   * @param {string} [options.phoneNumberId]  Meta phone_number_id    (default: BUSINESS_ID)
   * @param {string} [options.message]
   * @param {string} [options.profileName]
   */
  async createRoom(request, ctx, options = {}) {
    const fromNumber = options.fromNumber || randomPhoneNumber();
    const messageId = options.messageId || randomMessageId();
    const toNumber = options.toNumber || FrameworkConstants.BUSINESS_NUMBER;
    const phoneNumberId = options.phoneNumberId || FrameworkConstants.BUSINESS_ID;

    ctx.messageId = messageId;
    ctx.endUserNumber = fromNumber;

    const payload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'WHATSAPP_BUSINESS_ACCOUNT_ID',
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                metadata: { display_phone_number: toNumber, phone_number_id: phoneNumberId },
                contacts: [{ profile: { name: options.profileName || 'LiveChat User' }, wa_id: fromNumber }],
                messages: [
                  {
                    from: fromNumber,
                    id: messageId,
                    timestamp: currentTimestamp(),
                    type: 'text',
                    text: { body: options.message || 'Hello from automated test' },
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    const response = await request.post(`${FrameworkConstants.CHAT360_APP_BASE_URL}${FrameworkConstants.WEBHOOK_CREATE_PATH}`, {
      headers: { 'Content-Type': 'application/json' },
      data: payload,
    });
    await assertOk(response, 'Room create API');

    const text = await response.text();
    let roomId = null;
    if (!text || !text.trim()) {
      logger.debug('Room create API returned empty body with HTTP {} (async webhook acceptance)', response.status());
    } else {
      logger.debug('Room create API Response: {}', text);
      try {
        roomId = JSON.parse(text).entry[0].changes[0].value.roomId || null;
      } catch (_) {
        /* the response shape is not guaranteed – roomId is optional */
      }
    }
    ctx.roomId = roomId;
    logger.info('ROOM CREATED: {} (from {})', roomId || '(async)', fromNumber);
    return { roomId, fromNumber, messageId, status: response.status() };
  },

  /** POST /api/clientwidget_updated/room/chat_review – resolves (closes) a room. */
  async resolveRoom(request, ctx) {
    const token = ctx.accessToken || getDataProperty('chat360.access.token');
    if (!token) throw new Error('resolveRoom needs an access token – call AuthApi.login first or set CHAT360_ACCESS_TOKEN');

    const response = await request.post(`${FrameworkConstants.CHAT360_APP_BASE_URL}/api/clientwidget_updated/room/chat_review`, {
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      data: {
        close_chat_action: 'resolve',
        review_note: 'Automation test resolve',
        room_id: ctx.roomId,
        room_name: ctx.endUserNumber,
        feedback: {
          timeout: 86340,
          get_feedback: false,
          msg: 'Please rate between 1 to 5',
          thankMessage: 'Thank you',
          additionalFeedbackMessage: 'Thanks!',
        },
      },
    });
    await assertOk(response, 'Room resolve API');
    logger.info('ROOM RESOLVED: {}', ctx.roomId);
  },
};

module.exports = { AuthApi, RoomApi };
