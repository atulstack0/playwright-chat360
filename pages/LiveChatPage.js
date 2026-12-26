'use strict';
/**
 * LiveChatPage – port of `io.chat360.pages.livechatPage`.
 * Inbox, room search, chat session, notes, assignment, template modal.
 *
 * The Java class contained a lot of dormant locators/helpers (block user, star message, tags,
 * profile menu …). Only members that are exercised by the test-suite are ported; add the rest on
 * demand – the pattern is identical.
 */
const { expect } = require('@playwright/test');
const { BasePage } = require('./BasePage');
const { FrameworkConstants, TIMEOUTS } = require('../config/constants');
const { RoomApi } = require('../api/chat360-api');
const { TestContext } = require('../utils/test-context');
const { randomPhoneNumber, quoteForXPath } = require('../utils/helpers');
const logger = require('../utils/logger');

const ROOM_CARD = "//div[starts-with(@id, 'room__')]";

class LiveChatPage extends BasePage {
  constructor(page) {
    super(page);
    this.ctx = new TestContext();
    this.fromNumber = randomPhoneNumber(); // end-user number used for the room created by this run
    this.lastCreatedFromNumber = null;
    this.phoneNumber = null;

    this.liveChatNavLink = this.el("(//a[@href='/live-chats'])[1]");
    this.searchField = this.el("(//input[@placeholder='Search phone or name'])[1]");
    this.roomCardTitle = this.el("//div[starts-with(@id, 'room__')]//h1[contains(@class,'mantine-Title-root')]");

    // Assignment
    this.assignButton = this.el("//button[.//span[text()='Assign']]");
    this.assignChatButton = this.el("(//span[normalize-space()='Assign Chat'])[1]");
    this.assignSearchInput = this.el("(//input[@placeholder='Search for an Agent'])[1]");
    this.roomAssignmentHighlight = this.el("//div[contains(text(),' has been assigned ')]");

    // Archive / update status
    this.optionsButton = this.el("(//button[@aria-label='options'])[2]");
    this.updateChatStatusButton = this.el("//div[normalize-space()='Update Chat Status']");
    this.updateChatStatusDropdown = this.el("//input[@placeholder='Select status...']");
    this.updateChatStatusInput = this.el("//textarea[@placeholder='Enter message...']");
    this.askForFeedbackCheckbox = this.el("(//div[contains(@class,'mantine-Checkbox-inner')])[5]");
    this.updateChatStatusSubmitButton = this.el("(//button[contains(@type,'submit')])[2]");

    // Notes / template
    this.notesSessionButton = this.el("//span[normalize-space()='Notes']");
    this.templateIcon = this.el('//form//div[8]//button[1]//*[name()="svg"]');

    // Chat session
    this.enterChatButton = this.el("//button[contains(.,'Enter')]");
    this.messageTextarea = this.el("(//textarea[@placeholder='Type a message'])[1]");
    this.sendButton = this.el("(//button[@type='submit'])[1]");

    // Inbox filters
    this.filters = {
      unassigned: this.el("//div[contains(text(),'Unassigned')] | //span[contains(text(),'Unassigned')]"),
      assigned: this.el("//div[contains(text(),'Assigned')] | //span[contains(text(),'Assigned')]"),
      archived: this.el("//div[contains(text(),'Archived')] | //span[contains(text(),'Archived')]"),
      queued: this.el("//div[contains(text(),'Queued')] | //span[contains(text(),'Queued')]"),
    };
  }

  // ── Navigation ────────────────────────────────────────────────────────────
  async navigateToLiveChat() {
    logger.info('Navigating to Live Chat section');
    await this.waitForClickable(this.liveChatNavLink);
    await this.safeClick(this.liveChatNavLink);
    await this.handleMarketingOverlay();
  }

  async isLiveChatPageLoaded() {
    try {
      await this.page.waitForURL(`**${FrameworkConstants.LIVE_CHATS_PATH}*`, { timeout: TIMEOUTS.MEDIUM_WAIT });
      return true;
    } catch (_) {
      return false;
    }
  }

  // ── Room creation (API) ───────────────────────────────────────────────────
  /** Posts a simulated inbound WhatsApp message; returns the end-user number the room is named after. */
  async createRoom() {
    const result = await RoomApi.createRoom(this.page.request, this.ctx, {
      fromNumber: this.fromNumber,
      toNumber: FrameworkConstants.BUSINESS_NUMBER,
      phoneNumberId: FrameworkConstants.BUSINESS_ID,
      message: 'Hello from automated test',
    });
    this.phoneNumber = result.fromNumber;
    this.lastCreatedFromNumber = result.fromNumber;
    return result.fromNumber;
  }

  /** Archives a stale room for the number (if any) so the new room starts from a clean slate. */
  async createRoomWithCleanup() {
    await this.cleanupExistingRoom(this.fromNumber);
    return this.createRoom();
  }

  async cleanupExistingRoom(phoneNumber) {
    let roomFound = false;
    for (const section of ['Unassigned', 'Assigned']) {
      try {
        await this.clickInboxFilter(section);
        await this.type(this.searchField, phoneNumber);
        const card = this.el(`//div[starts-with(@id,'room__')]/div/div/div/h1[contains(text(),${quoteForXPath(phoneNumber)})]`);
        const present = await card
          .waitFor({ state: 'visible', timeout: TIMEOUTS.SMALL_WAIT })
          .then(() => true)
          .catch(() => false);
        if (present) {
          roomFound = true;
          await this.safeClick(card);
          await this.archiveCurrentRoom();
          await this.type(this.searchField, '');
          break;
        }
      } catch (error) {
        logger.warn('Cleanup check for {} failed: {}', section, error.message);
      }
    }
    logger.info(roomFound ? 'Existing room archived' : 'No existing room to clean up');

    await this.clickInboxFilter('Unassigned');
    await this.type(this.searchField, '').catch(() => {});
    return roomFound;
  }

  async archiveCurrentRoom() {
    await this.safeClick(this.optionsButton);
    await this.safeClick(this.updateChatStatusButton);
    await this.safeClick(this.updateChatStatusDropdown);
    await this.updateChatStatusDropdown.press('ArrowDown');
    await this.updateChatStatusDropdown.press('Enter');
    await this.safeClick(this.updateChatStatusInput);
    await this.type(this.updateChatStatusInput, 'Resolving this room by automation');

    // "Ask for feedback" must be OFF
    const checkbox = this.askForFeedbackCheckbox;
    try {
      const input = checkbox
        .locator("xpath=.//input | ./ancestor::div[contains(@class,'mantine-Checkbox-root')][1]//input")
        .first();
      if ((await input.count()) > 0 && (await input.isChecked())) {
        await this.safeClick(checkbox);
      } else {
        const ariaChecked = await checkbox.getAttribute('aria-checked').catch(() => null);
        const dataChecked = await checkbox.getAttribute('data-checked').catch(() => null);
        if (ariaChecked === 'true' || dataChecked === 'true') await this.safeClick(checkbox);
      }
    } catch (error) {
      logger.warn('Could not verify feedback checkbox state: {}', error.message);
    }
    await this.safeClick(this.updateChatStatusSubmitButton);
    await this.updateChatStatusSubmitButton.waitFor({ state: 'hidden', timeout: TIMEOUTS.MEDIUM_WAIT }).catch(() => {});
  }

  // ── Search / list ─────────────────────────────────────────────────────────
  async searchRoomByPhone(phoneNumber) {
    await this.waitForVisible(this.searchField);
    await this.type(this.searchField, phoneNumber);
  }

  async clearSearchBar() {
    await this.waitForVisible(this.searchField);
    await this.type(this.searchField, '');
  }

  /** Re-runs the search every `waitBetweenSeconds` until a room card shows up (room creation is asynchronous). */
  async waitForRoomToAppearAfterCreation(phoneNumber, maxAttempts, waitBetweenSeconds) {
    try {
      await this.waitUntil(
        async () => {
          await this.type(this.searchField, phoneNumber);
          return (await this.all(ROOM_CARD).count()) > 0;
        },
        {
          timeout: maxAttempts * waitBetweenSeconds * 1000,
          interval: waitBetweenSeconds * 1000,
          message: `Room for ${phoneNumber} did not appear`,
        },
      );
      return true;
    } catch (error) {
      logger.warn(error.message);
      return false;
    }
  }

  async getRoomCardTitle() {
    await this.waitForVisible(this.roomCardTitle);
    return this.getText(this.roomCardTitle);
  }

  async isChatListDisplayed() {
    try {
      const first = this.el(ROOM_CARD);
      await first.waitFor({ state: 'attached', timeout: TIMEOUTS.SMALL_WAIT });
      return await first.isVisible();
    } catch (_) {
      return false;
    }
  }

  async clickInboxFilter(category) {
    const qCat = quoteForXPath(category);
    const target = this.filters[category.toLowerCase()] || this.el(`//div[contains(text(),${qCat})] | //span[contains(text(),${qCat})]`);
    try {
      await this.waitForVisible(target);
      await this.safeClick(target);
    } catch (error) {
      logger.warn("Inbox filter '{}' click failed ({}), trying exact text match", category, error.message);
      await this.clickWithJS(`//*[text()=${qCat}]`, TIMEOUTS.SMALL_WAIT).catch(() => {});
    }
  }

  // ── Chat room ─────────────────────────────────────────────────────────────
  async openChatRoom(phoneNumber) {
    try {
      await this.handleMarketingOverlay();
      await this.searchRoomByPhone(phoneNumber);
      const roomCard = this.el("//div[contains(@id,'room__')] | //div[contains(@class,'room-card')]");
      await this.waitForClickable(roomCard, TIMEOUTS.MEDIUM_WAIT);
      await this.safeClick(roomCard);
      await this.page.waitForURL(/.*\/live-chats\/[a-zA-Z0-9-]+/, { timeout: TIMEOUTS.MEDIUM_WAIT });
      return true;
    } catch (error) {
      logger.warn('openChatRoom failed: {}', error.message);
      return false;
    }
  }

  getChatRoomUrl() {
    return this.page.url();
  }

  async isCustomerInfoVisible() {
    try {
      // Dismiss any lingering marketing overlay gracefully (never remove React-managed portal nodes directly)
      await this.handleMarketingOverlay();
      const overlay = this.el('.mantine-Modal-root, .mantine-Overlay-root');
      if (await overlay.isVisible().catch(() => false)) {
        await this.page.keyboard.press('Escape').catch(() => {});
        await overlay.waitFor({ state: 'hidden', timeout: TIMEOUTS.SMALL_WAIT }).catch(() => {});
      }
      const info = this.el(
        "//button[contains(text(),'View')] | //button[contains(text(),'Edit')] | //div[contains(@class,'cur-bot-name')] | " +
          "//button[contains(text(),'Assign')] | //button[contains(text(),'Join')] | " +
          "//*[contains(text(),'Location')] | //*[contains(text(),'Phone No.')]",
      );
      await info.waitFor({ state: 'visible', timeout: TIMEOUTS.MEDIUM_WAIT });
      return true;
    } catch (_) {
      return false;
    }
  }

  async enterChatSession() {
    try {
      // "Enter" is only shown when the chat is not yet joined – optional
      await this.enterChatButton.waitFor({ state: 'visible', timeout: TIMEOUTS.SMALL_WAIT })
        .then(() => this.safeClick(this.enterChatButton))
        .catch(() => logger.info('Enter button not present – chat already joined'));
      await this.waitForVisible(this.messageTextarea, TIMEOUTS.SMALL_WAIT);
      return true;
    } catch (error) {
      logger.warn('enterChatSession failed: {}', error.message);
      return false;
    }
  }

  async isMessageInputEnabled() {
    try {
      await this.waitForVisible(this.messageTextarea);
      return await this.messageTextarea.isEnabled();
    } catch (_) {
      return false;
    }
  }

  async sendMessageToChat(message) {
    try {
      await this.waitForVisible(this.messageTextarea);
      await this.type(this.messageTextarea, message);
      try {
        await this.waitForClickable(this.sendButton, TIMEOUTS.SMALL_WAIT);
        await this.safeClick(this.sendButton);
      } catch (_) {
        await this.messageTextarea.press('Enter');
      }
      return true;
    } catch (error) {
      logger.warn('sendMessageToChat failed: {}', error.message);
      return false;
    }
  }

  async verifyMessageVisible(messageText) {
    try {
      const bubble = this.el(`//*[contains(text(), ${quoteForXPath(messageText)})]`);
      await bubble.waitFor({ state: 'visible', timeout: TIMEOUTS.MEDIUM_WAIT });
      await bubble.scrollIntoViewIfNeeded();
      return true;
    } catch (_) {
      return false;
    }
  }

  // ── Assign / notes / template ─────────────────────────────────────────────
  async assignChatToAgent(agentName) {
    await this.waitForClickable(this.assignButton);
    await this.safeClick(this.assignButton);

    await this.type(this.assignSearchInput, agentName);
    await this.safeClick(this.el(`//div[contains(text(), ${quoteForXPath(agentName)})]`));

    await this.waitForVisible(this.assignChatButton);
    await this.safeClick(this.assignChatButton);

    // Verify through the "Assigned" tab
    await this.safeClick(this.filters.assigned);
    await this.safeClick(this.searchField);
    await this.type(this.searchField, this.phoneNumber);
    await this.waitForClickable(this.roomCardTitle);
    await this.safeClick(this.roomCardTitle);

    await this.waitForVisible(this.roomAssignmentHighlight);
    const highlight = await this.getText(this.roomAssignmentHighlight);
    expect(highlight, 'Assignment highlight text').toContain('has been assigned');
  }

  async verifyNoteAdded(noteText) {
    await this.waitForVisible(this.notesSessionButton);
    await this.safeClick(this.notesSessionButton);

    const addNote = this.el("//span[normalize-space()='Add Note']");
    await this.waitForVisible(addNote);
    await this.safeClick(addNote);

    const noteInput = this.el("//input[@placeholder='Add note here..']");
    await this.waitForVisible(noteInput);
    await this.type(noteInput, noteText);

    const confirm = this.el("//span[normalize-space()='ADD']");
    await this.waitForClickable(confirm);
    await this.safeClick(confirm);

    const savedNote = this.el(`//div[normalize-space()=${quoteForXPath(noteText)}]`);
    await this.waitForVisible(savedNote);
    expect(await this.getText(savedNote)).toBe(noteText);
  }

  async verifySenderEmail(noteText) {
    const sender = this.el(`//div[normalize-space()=${quoteForXPath(noteText)}]/following-sibling::div[1]/div[1]`);
    await expect(sender, 'Sender email not verified in notes section').toHaveText(FrameworkConstants.LOGIN_EMAIL, {
      timeout: TIMEOUTS.LONG_WAIT,
    });
  }

  async openTemplateModal() {
    await this.waitForClickable(this.templateIcon);
    await this.safeClick(this.templateIcon);
  }

  /** Asserts that the Send Template modal/drawer is visible after clicking the template icon. */
  async isTemplateModalVisible(timeout = TIMEOUTS.MEDIUM_WAIT) {
    const modal = this.el(
      "//div[@role='dialog'] | //div[contains(@class,'mantine-Modal-content')] | //input[@placeholder='Search for a template'] | //*[contains(text(),'Select Template')]",
    );
    return modal.waitFor({ state: 'visible', timeout }).then(() => true).catch(() => false);
  }
}

module.exports = { LiveChatPage };
