'use strict';
/**
 * TemplatePage – port of `io.chat360.pages.TemplatePage` (WhatsApp template creation / approval / deletion).
 */
const { expect, test } = require('@playwright/test');
const { BasePage } = require('./BasePage');
const { FrameworkConstants, TIMEOUTS } = require('../config/constants');
const { getBaseUrl, getCurrentEnvironment } = require('../config/environment');
const { sampleMedia, carouselData, bodyParams } = require('../data/templates.data');
const { currentTimePrinter } = require('../utils/helpers');
const executionLogger = require('../utils/execution-logger');
const logger = require('../utils/logger');

const SELECT_DROPDOWN = "//div[contains(@class, 'mantine-Select-dropdown')]";
const STATUS_CELL = "(//tbody[@role='rowgroup']//tr[1]//td[@role='cell'])[7]//span";
const REFRESH_STATUS_BTN = "(//tbody[@role='rowgroup']//tr[1]//td[@role='cell'])[8]//button[2]";

class TemplatePage extends BasePage {
  constructor(page) {
    super(page);

    this.templateName = '';
    this.lastCategory = '';
    this.lastType = '';
    this.messageToSend = '';
    this.approvalStatus = '';

    this.marketingTemplateMsg = FrameworkConstants.MARKETING_TEMPLATE_MSG;
    this.utilityTemplateMsg = FrameworkConstants.UTILITY_TEMPLATE_MSG;
    this.authenticationTemplateMsg = FrameworkConstants.AUTH_TEMPLATE_MSG;

    // ── Locators ────────────────────────────────────────────────────────────
    this.campaignLink = this.el("//a[@href='/campaign']");
    this.templatesTab = this.el("//span[normalize-space()='Templates']");
    this.createTemplateButton = this.el("(//span[normalize-space()='Create New Template'])[1]");
    this.templateNameField = this.el("//input[@placeholder='Type Template Name']");
    this.categoryInput = this.el(
      "//div[contains(@class, 'mantine-Select-wrapper')]//input[contains(@class, 'mantine-Select-input')]",
    );
    this.templateTypeInput = this.el("//input[@placeholder='Choose Template Type']");
    this.languageInput = this.el("//input[@placeholder='Type to select Language']");
    this.templateTextArea = this.el("//div[@data-placeholder='Enter Template Text']/div");
    this.messageBubbleTextArea = this.el("//div[@data-placeholder='Enter Message Bubble']/div");
    this.chooseButtonsButton = this.el("//span[normalize-space()='Choose Buttons']");
    this.replyButton = this.el("//div[normalize-space()='Reply']");
    this.urlButton = this.el("//div[normalize-space()='URL']");
    this.carouselBodyTextArea = this.el(
      "//textarea[@placeholder='Enter Carousel Body (Minimum Length of 20 characters)']",
    );
    this.quickReplyLabelInput = this.el("//input[@placeholder='Enter Quick Reply Label']");
    this.urlLabelInput = this.el("//input[@placeholder='Enter URL Label']");
    this.urlLinkInput = this.el("//input[@placeholder='Enter URL Link']");
    this.imageRadioButton = this.el("(//input[@value='image'])[1]");
    this.exampleMediaInput = this.el("//input[@placeholder='Example Media 1']");
    this.businessNumberInput = this.el("//input[@placeholder='Select Business Number']");
    this.bodyParamIndex1Input = this.el("//input[@placeholder='Index 1']");
    this.buttonParamIndex1Input = this.el("//input[@name='buttonParams.0.param']");
    this.nextButton = this.el("//span[normalize-space()='Next'] | //button[@type='submit']");
    this.previewText = this.el("(//p[contains(.,'{{1}}') or @dir='ltr'])[1]");
    this.saveSubmitButton = this.el("(//span[normalize-space()='Save & Submit'])[1]");
    this.templateSearchInput = this.el("//input[@placeholder='Type to search...']");
  }

  // ── Navigation ────────────────────────────────────────────────────────────
  async navigateToTemplateSection() {
    logger.info('Navigating to Template Section');
    await this.goto(getBaseUrl() + FrameworkConstants.CAMPAIGN_PATH);
    await this.handleMarketingOverlay();
    await this.waitForClickable(this.createTemplateButton);
  }

  // ── Create ────────────────────────────────────────────────────────────────
  async createTemplate(category, type) {
    logger.info('Starting template creation for category: {}, type: {}', category, type);
    this.lastCategory = category;
    this.lastType = type;

    await this.waitForClickable(this.createTemplateButton);
    await this.safeClick(this.createTemplateButton);

    this.templateName = `wa_${category.toLowerCase()}_${type.toLowerCase()}_eng_temp_${currentTimePrinter()}`;
    await this.type(this.templateNameField, this.templateName);
    logger.info('Entered template name: {}', this.templateName);

    await this.selectCategory(category);
    await this.selectLanguage('English');

    if (category.toLowerCase() === 'authentication') {
      await this.createAuthenticationTemplate();
    } else if (category.toLowerCase() === 'marketing' && type.toLowerCase() === 'carousel') {
      await this.createMarketingCarouselTemplate(type);
    } else {
      await this.createStandardTemplate(category, type);
    }

    await this.waitForClickable(this.saveSubmitButton);
    await this.safeClick(this.saveSubmitButton);
    logger.info('Clicked save & submit button');
  }

  async createStandardTemplate(category, type) {
    await this.selectTemplateType(type);
    const kind = type.toLowerCase();

    switch (kind) {
      case 'text':
        this.messageToSend = this.getMessageForCategory(category);
        await this.fillTemplateTextArea(this.messageToSend, 'text');
        await this.waitForVisible(this.previewText);
        await this.selectBusinessNumber();
        await this.safeClick(this.nextButton);
        await this.fillBodyParams();
        break;
      case 'image':
      case 'video':
      case 'document': {
        this.messageToSend = this.getMessageForCategory(category);
        await this.fillTemplateTextArea(this.messageToSend, kind);
        await this.selectBusinessNumber();
        await this.safeClick(this.nextButton);
        await this.selectMedia(sampleMedia[kind]);
        await this.fillBodyParams();
        break;
      }
      default:
        logger.warn('Unknown template type: {}', type);
    }
  }

  async createAuthenticationTemplate() {
    await this.selectBusinessNumber();
    await this.safeClick(this.nextButton);
    await this.type(this.bodyParamIndex1Input, bodyParams.authIndex1);
    await this.safeClick(this.buttonParamIndex1Input);
    await this.type(this.buttonParamIndex1Input, bodyParams.authButton);
  }

  async createMarketingCarouselTemplate(type) {
    await this.selectTemplateType(type);

    await this.safeClick(this.messageBubbleTextArea);
    await this.replaceEditableText(this.messageBubbleTextArea, `This is a test carousel template. ${currentTimePrinter()}`);

    await this.selectBusinessNumber();

    await this.safeClick(this.carouselBodyTextArea);
    await this.type(this.carouselBodyTextArea, `This is a test carousel template body. ${currentTimePrinter()}`);

    // Buttons: Quick-reply + URL
    await this.safeClick(this.chooseButtonsButton);
    await this.safeClick(this.replyButton);
    await this.safeClick(this.chooseButtonsButton);
    await this.safeClick(this.urlButton);

    await this.safeClick(this.quickReplyLabelInput);
    await this.type(this.quickReplyLabelInput, carouselData.quickReplyLabel);
    await this.safeClick(this.urlLabelInput);
    await this.type(this.urlLabelInput, carouselData.urlLabel);
    await this.safeClick(this.urlLinkInput);
    await this.type(this.urlLinkInput, carouselData.urlLink);

    await this.safeClick(this.nextButton);

    // Card media – image
    await this.safeClick(this.imageRadioButton);
    await this.safeClick(this.exampleMediaInput);
    await this.pickSampleMedia(sampleMedia.image);
  }

  // ── Verification ──────────────────────────────────────────────────────────
  async verifyTemplateCreation() {
    logger.info('Verifying template creation...');

    // Success toast – several wordings exist, so wait for the first that shows up (single 5 s wait
    // instead of Selenium's 5 sequential 5 s waits)
    const toastLocators = [
      "//div[contains(text(),'Template created successfully')]",
      "//div[contains(text(),'Template Created Successfully')]",
      "//div[contains(text(),'created successfully')]",
      "//div[contains(@class,'mantine-Notification')]//div[contains(text(),'success')]",
      "//*[contains(text(),'success') and contains(text(),'Template')]",
    ];
    const anyToast = toastLocators
      .map((selector) => this.all(selector))
      .reduce((combined, locator) => combined.or(locator))
      .first();
    const toastSeen = await anyToast
      .waitFor({ state: 'visible', timeout: TIMEOUTS.SMALL_WAIT })
      .then(() => true)
      .catch(() => false);
    if (!toastSeen) logger.warn('Success toast not found, but proceeding to verify template in table');
    logger.info('Template created successfully');

    // Search the new template in the list
    await this.waitForPresent(this.templateSearchInput);
    await this.safeClick(this.templateSearchInput);
    await this.type(this.templateSearchInput, this.templateName);
    logger.info('Searched for template: {}', this.templateName);

    let templateNameText = '';
    try {
      const templateCell = this.el(`//div[contains(text(),'${this.templateName.substring(0, 20)}')]`);
      await templateCell.waitFor({ state: 'attached', timeout: TIMEOUTS.FLUENT_WAIT_TIMEOUT });
      templateNameText = await this.getText(templateCell);
    } catch (error) {
      logger.warn('Could not find template by name, falling back to first cell: {}', error.message);
      const firstCell = this.el("(//td[@role='cell'])[1]/span[1]/div[1]");
      await this.waitForPresent(firstCell);
      templateNameText = await this.getText(firstCell);
    }

    logger.info('Expected template name: {} | Actual template name from UI: {}', this.templateName, templateNameText);
    expect(
      templateNameText,
      `Template name mismatch! Expected to contain: [${this.templateName}] but found: [${templateNameText}]`,
    ).toContain(this.templateName);

    const categoryName = await this.getText(await this.waitForPresent("(//tbody[@role='rowgroup']//tr[1]//td[@role='cell'])[2]"));
    const businessNumber = await this.getText(await this.waitForPresent("(//tbody[@role='rowgroup']//tr[1]//td[@role='cell'])[5]"));
    const status = await this.getText(await this.waitForPresent(STATUS_CELL));
    logger.info('Category: {} | Business number: {} | Approval status: {}', categoryName, businessNumber, status);

    this.logTemplateCreation();
  }

  /**
   * Polls the status column (refreshing every 5 s) until the template is "Approved" or the
   * 1-minute budget is exhausted. Like the Selenium version this never fails the test – Meta's approval
   * time is outside our control – but the final status is exposed as a test annotation.
   */
  async templateApproval() {
    logger.info('Starting template approval polling');
    try {
      await this.waitUntil(
        async () => {
          const statusText = (await this.getText(this.el(STATUS_CELL))) || '';
          this.approvalStatus = statusText;
          if (/^approved$/i.test(statusText)) return true;
          if (!/^pending$/i.test(statusText)) logger.warn('Unexpected status: {}', statusText);
          await this.clickWithJS(REFRESH_STATUS_BTN, TIMEOUTS.SMALL_WAIT).catch(() => {});
          return false;
        },
        {
          timeout: TIMEOUTS.TEMPLATE_APPROVAL_TIMEOUT,
          interval: TIMEOUTS.TEMPLATE_APPROVAL_POLLING,
          message: 'Template not approved',
        },
      );
      logger.info('Template approved');
    } catch (error) {
      logger.warn('Template approval not confirmed within the polling window: {}', error.message);
    }
    try {
      test.info().annotations.push({ type: 'template-approval-status', description: `${this.templateName}: ${this.approvalStatus}` });
    } catch (_) {
      /* not running inside a test */
    }
  }

  // ── Delete ────────────────────────────────────────────────────────────────
  async deleteTemplate(templateNameToDelete) {
    logger.info('Attempting to delete template: {}', templateNameToDelete);
    await this.waitForPresent(this.templateSearchInput);
    await this.type(this.templateSearchInput, templateNameToDelete);

    const deleteButton = this.el(`//td[contains(.,'${templateNameToDelete}')]/following-sibling::td//button[contains(.,'Delete')]`);
    await this.waitForClickable(deleteButton);
    await this.safeClick(deleteButton);

    const confirmDelete = this.el("//button[contains(.,'Confirm Delete')]");
    await this.waitForClickable(confirmDelete);
    await this.safeClick(confirmDelete);

    const success = this.el("//div[contains(text(),'Template deleted successfully')]");
    await this.waitForPresent(success);
    expect(await this.isDisplayed(success), 'Template deletion success message not displayed.').toBe(true);
    logger.info('Template deleted successfully: {}', templateNameToDelete);
  }

  // ── Form helpers ──────────────────────────────────────────────────────────
  async selectBusinessNumber() {
    const businessNumber = FrameworkConstants.BUSINESS_NUMBER;
    logger.info('Selecting business number: {}', businessNumber);

    const hiddenInput = this.el("//input[@name='businessNumber']");
    const currentValue = await hiddenInput.inputValue().catch(() => '');
    if (currentValue && currentValue.includes(businessNumber)) {
      logger.info('Business number already selected, skipping');
      return;
    }

    const inputField = this.businessNumberInput;
    await this.waitForClickable(inputField, TIMEOUTS.FLUENT_WAIT_TIMEOUT);
    await this.safeClick(inputField);
    const optionByNumber = this.el(`${SELECT_DROPDOWN}//div[contains(text(), '${businessNumber}')]`);
    const foundByNumber = await optionByNumber.waitFor({ state: 'visible', timeout: 3_000 }).then(() => true).catch(() => false);
    if (foundByNumber) {
      await this.safeClick(optionByNumber);
    } else {
      const firstOption = this.el(`${SELECT_DROPDOWN}//*[@role='option']`);
      await this.waitForClickable(firstOption, TIMEOUTS.MEDIUM_WAIT);
      await this.safeClick(firstOption);
    }
    logger.info('Business number selected: {}', businessNumber);
  }

  async selectCategory(category) {
    await this.safeClick(this.categoryInput);
    const option = this.el(`${SELECT_DROPDOWN}//div[text()='${category.toUpperCase()}']`);
    await this.waitForClickable(option);
    await this.safeClick(option);
    logger.info('Selected category: {}', category);
  }

  async selectTemplateType(type) {
    await this.safeClick(this.templateTypeInput);
    const option = this.el(`${SELECT_DROPDOWN}//div[text()='${type}']`);
    await this.waitForClickable(option);
    await this.safeClick(option);
    logger.info('Selected type: {}', type);
  }

  async selectLanguage(language) {
    await this.safeClick(this.languageInput);
    await this.languageInput.fill(language);
    const option = this.el(`${SELECT_DROPDOWN}//div[text()='${language}']`);
    await this.waitForClickable(option);
    await this.safeClick(option);
    logger.info('Selected language: {}', language);
  }

  /** Opens the media picker, drills into the "AT Test Data" folder and chooses `mediaName`. */
  async selectMedia(mediaName) {
    const mediaInput = this.el("//input[@placeholder='Example Media']");
    await this.waitForPresent(mediaInput);
    await this.safeClick(mediaInput);
    logger.info('Opened media picker');
    await this.pickSampleMedia(mediaName);
  }

  async pickSampleMedia(mediaName) {
    const folder = this.el("//div[contains(text(),'AT Test Data')]");
    await this.waitForClickable(folder);
    await this.safeClick(folder);

    const media = this.el(`//div[contains(text(),'${mediaName}')]`);
    await this.waitForClickable(media);
    await this.safeClick(media);
    logger.info('Selected sample media: {}', mediaName);

    await this.clickWithJS("//span[normalize-space()='Send']");
    logger.info('Clicked send button for media');
  }

  async fillBodyParams() {
    try {
      const heading = this.el("//h3[normalize-space()='Body Params']");
      if ((await heading.count()) > 0 && (await heading.isVisible())) {
        await this.el("//input[@placeholder='Index 1']").fill(bodyParams.index1);
        logger.info('Entered text in Index 1 field.');
        await this.el("//input[@placeholder='Index 2']").fill(bodyParams.index2);
        logger.info('Entered text in Index 2 field.');
      } else {
        logger.info('no param found.');
      }
    } catch (error) {
      logger.warn('Could not fill body params: {}', error.message);
    }
  }

  getMessageForCategory(category) {
    if (/^marketing$/i.test(category)) return this.marketingTemplateMsg;
    if (/^utility$/i.test(category)) return this.utilityTemplateMsg;
    return this.authenticationTemplateMsg;
  }

  /**
   * The template body is a rich-text (contenteditable) editor. Selenium's `sendKeys` often failed on it and
   * needed a JS `value=` fallback; Playwright can type into contenteditable elements directly, with a
   * DOM-based fallback kept only as a safety net.
   */
  async fillTemplateTextArea(message, templateType) {
    logger.info('Attempting to fill template text area for {} template', templateType);
    expect(
      await this.exists("//div[@data-placeholder='Enter Template Text']"),
      'Template text area is not accessible',
    ).toBe(true);

    const fullMessage = `${message}\n${currentTimePrinter()}`;
    await this.waitForVisible(this.templateTextArea);
    await this.replaceEditableText(this.templateTextArea, fullMessage);

    const entered = ((await this.templateTextArea.textContent()) || '').trim();
    if (!entered) {
      logger.warn('Typing did not register, falling back to DOM assignment for {} template', templateType);
      await this.templateTextArea.evaluate((node, text) => {
        node.textContent = text;
        node.dispatchEvent(new Event('input', { bubbles: true }));
      }, fullMessage);
      const retried = ((await this.templateTextArea.textContent()) || '').trim();
      expect(retried, 'Failed to fill template text area using both typing and DOM fallback').not.toBe('');
    }
    logger.info('Successfully filled template text area for {} template', templateType);
  }

  /** Select-all + delete, then insert `text` into a contenteditable element (fast & reliable for Tiptap/ProseMirror). */
  async replaceEditableText(target, text) {
    const locator = this.loc(target);
    await locator.click();
    await locator.press('Control+A');
    await locator.press('Delete');
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i]) await this.page.keyboard.insertText(lines[i]);
      if (i < lines.length - 1) await this.page.keyboard.press('Enter');
    }
  }

  logTemplateCreation() {
    const env = getCurrentEnvironment();
    try {
      executionLogger.logTemplate(env, this.templateName, this.lastCategory, this.lastType);
      logger.info('Logged template creation: {}', this.templateName);
    } catch (error) {
      logger.error('Failed to log template creation: {}', error.message);
    }
  }
}

module.exports = { TemplatePage };
