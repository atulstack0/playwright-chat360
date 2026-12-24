'use strict';
/**
 * Port of `io.chat360.tests.livechat.roomCreation`.
 *
 * The Java class only had a `main()` (bulk-creates 10 rooms with a ChromeDriver that was never used for
 * anything but constructing the page object) – TestNG never ran it. Rooms are created through the webhook
 * API, so no browser is needed at all: this uses Playwright's `request` fixture (≈100× faster).
 *
 * Tagged @utility – excluded from `npm run test:overall`; run explicitly:  npx playwright test room-creation
 */
const { test, expect } = require('../../fixtures');
const { RoomApi } = require('../../api/chat360-api');
const { FrameworkConstants } = require('../../config/constants');
const { randomPhoneNumber } = require('../../utils/helpers');

const ROOMS_TO_CREATE = Number(process.env.ROOMS_TO_CREATE || 10);

test.describe('Room Creation (API)', () => {
  // each room is independent -> data-driven + parallel
  for (let i = 1; i <= ROOMS_TO_CREATE; i += 1) {
    test(`Create live-chat room #${i}`, { tag: ['@utility', '@livechat'] }, async ({ request, testContext }) => {
      const result = await RoomApi.createRoom(request, testContext, {
        fromNumber: randomPhoneNumber(),
        toNumber: FrameworkConstants.BUSINESS_NUMBER,
        phoneNumberId: FrameworkConstants.BUSINESS_ID,
        message: `Hello from automated test #${i}`,
      });
      expect(result.status).toBe(200);
      expect(result.fromNumber).toMatch(/^91\d{10}$/);
    });
  }
});
