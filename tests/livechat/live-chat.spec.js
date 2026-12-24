'use strict';
/**
 * Port of `io.chat360.tests.livechat.liveChatTest`.
 *
 *  • one browser for the whole class + dependsOnMethods  ->  useSharedPage() + serial mode
 *  • @BeforeMethod setupPages (lazy page object)          ->  beforeAll (page object is stateless apart from phone numbers)
 *  • Helper.sleep(n) / retry-by-sleep                     ->  expect.poll / web-first assertions
 *
 * Note: the Selenium class chained priorities 6-10 off `loginandNavigateToLiveChat` / `verifyRoomCreation`; in
 * serial mode a failure in an earlier test skips everything after it, which is the stricter (and simpler) form.
 */
const { test, expect, useSharedPage } = require('../../fixtures');
const { LiveChatPage } = require('../../pages/LiveChatPage');
const { LoginPage } = require('../../pages/LoginPage');
const { FrameworkConstants } = require('../../config/constants');
const { currentTimePrinter } = require('../../utils/helpers');
const logger = require('../../utils/logger');

const TAGS = ['@livechat', '@smoke', '@regression'];

test.describe('Live Chat', () => {
  test.describe.configure({ mode: 'serial' });

  const session = useSharedPage();
  /** @type {LiveChatPage} */
  let livechatPage;
  let testPhoneNumber; // stored across tests (room created in test 2)
  const currentTime = currentTimePrinter();

  test.beforeAll(() => {
    livechatPage = new LiveChatPage(session.page);
    logger.info('Initialized LiveChatPage');
  });

  test('Livechat | Login and Navigate to Live Chat', { tag: TAGS }, async () => {
    const page = session.page;
    const loginPage = new LoginPage(page);
    await loginPage.open(); // BaseTest.@BeforeClass opened the application URL

    await loginPage.login(FrameworkConstants.LOGIN_EMAIL, FrameworkConstants.LOGIN_PASSWORD);
    await livechatPage.navigateToLiveChat();

    expect(await livechatPage.isLiveChatPageLoaded(), 'Live Chat page should be loaded').toBe(true);
    expect(page.url(), "URL should contain '/live-chats'").toContain('/live-chats');
  });

  test('Livechat | Create Room and Search', { tag: TAGS }, async () => {
    testPhoneNumber = await livechatPage.createRoomWithCleanup();
    expect(testPhoneNumber, 'Phone number should not be empty').toBeTruthy();
    logger.info('Room created with phone: {}', testPhoneNumber);

    await livechatPage.searchRoomByPhone(testPhoneNumber);
    const roomAppeared = await livechatPage.waitForRoomToAppearAfterCreation(testPhoneNumber, 5, 5);
    expect(roomAppeared, 'Room should appear in search results after creation (waited 25s with retries)').toBe(true);

    // The card title is rendered asynchronously – poll instead of sleeping 5 s twice
    await expect
      .poll(() => livechatPage.getRoomCardTitle(), { message: 'Room card title should match phone number', timeout: 15_000 })
      .toBe(testPhoneNumber);
  });

  test('Livechat | Open Chat Room', { tag: TAGS }, async () => {
    expect(await livechatPage.openChatRoom(testPhoneNumber), 'Chat room should open successfully').toBe(true);
    expect(livechatPage.getChatRoomUrl(), "URL should contain '/live-chats/'").toContain('/live-chats/');
    expect(await livechatPage.isCustomerInfoVisible(), 'Customer info panel should be visible after opening room').toBe(true);
  });

  test('Livechat | Enter Chat Session', { tag: TAGS }, async () => {
    expect(await livechatPage.enterChatSession(), 'Chat session should be entered successfully').toBe(true);
    expect(await livechatPage.isMessageInputEnabled(), 'Message input should be enabled after entering session').toBe(true);
  });

  test('Livechat | Send Message', { tag: TAGS }, async () => {
    const testMessage = `Automated test message - ${currentTimePrinter()}`;
    logger.info('Sending test message: {}', testMessage);

    expect(await livechatPage.sendMessageToChat(testMessage), 'Message should be sent successfully').toBe(true);
    expect(
      await livechatPage.verifyMessageVisible(testMessage),
      `Message should be visible in chat history. Expected text: ${testMessage}`,
    ).toBe(true);
  });

  test('Livechat | Filter by Inbox Category', { tag: TAGS }, async () => {
    await livechatPage.clearSearchBar();

    for (const category of ['Unassigned', 'Assigned', 'Archived']) { // "Queued" intentionally disabled (as in Selenium)
      await livechatPage.clickInboxFilter(category);
      const listVisible = await livechatPage.isChatListDisplayed();
      if (category === 'Unassigned') {
        expect(listVisible, `Chat list should be displayed for category: ${category}`).toBe(true);
      } else {
        logger.info("Category '{}' list visible: {} (Empty list is expected for fresh env)", category, listVisible);
      }
    }

    // Restore state for the following tests: Unassigned + test chat opened
    await livechatPage.clickInboxFilter('Unassigned');
    if (testPhoneNumber) {
      await livechatPage.searchRoomByPhone(testPhoneNumber);
      await livechatPage.waitForVisible(livechatPage.roomCardTitle);
      await livechatPage.openChatRoom(testPhoneNumber);
    }
  });

  test('Livechat | Verify Assign Agent Flow', { tag: TAGS }, async () => {
    await livechatPage.assignChatToAgent(FrameworkConstants.AGENT_NAME);
  });

  test('Livechat | Verify Note Added', { tag: TAGS }, async () => {
    await livechatPage.verifyNoteAdded(`Test Note ${currentTime}`);
  });

  test('Livechat | Verify Note Sender Email', { tag: TAGS }, async () => {
    await livechatPage.verifySenderEmail(`Test Note ${currentTime}`);
  });

  test('Livechat | Verify Send Template', { tag: TAGS }, async () => {
    await livechatPage.openTemplateModal();
    logger.info('Template modal opened');
  });
});
