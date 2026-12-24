'use strict';
/**
 * Campaign / Super-admin / webhook / MoEngage / WhatsApp / widget test data
 * (values copied verbatim from the Selenium tests).
 */
const path = require('path');
const { FrameworkConstants } = require('../config/constants');

const DATA_DIR = path.resolve(__dirname);

const campaignData = {
  /** `src/test/resources/files/me and only me.xlsx` */
  recipientsFile: path.join(DATA_DIR, 'files', 'me and only me.xlsx'),
  /** alternative recipient list that existed in the repo */
  officeNumbersFile: path.join(DATA_DIR, 'files', 'office numbers.xlsx'),
  /** CSV recipients for the video-template campaign */
  videoRecipientsCsv: path.join(DATA_DIR, 'csv', 'Samplevideo.csv'),
  get templateName() {
    return FrameworkConstants.DEFAULT_TEMPLATE_NAME;
  },
  campaignNamePrefix: 'Test Campaign ',
  testMessage: { testNumber: '8552078787', userName: 'testuser1', testEmail: 'testuser@example.com' },
  /** Column mapping used by CampaignPage.mapTemplateParameters (template parameter -> Excel column) */
  parameterMapping: [
    ['country_code', 'County code'],
    ['whatsapp_number', 'phone'],
    ['link', 'link'],
    ['UserName', 'first_name'],
    ['UserEmail', 'Tags'],
  ],
};

const webhookData = {
  /** Kept identical to the Selenium suite so leftovers from older runs are cleaned up as well. */
  name: 'Test Webhook by Selenium',
  payloadUrl: 'https://test360byautomation.requestcatcher.com',
  eventsToSelect: 10,
  expectedSnippets: 10,
};

const moengageData = {
  segmentName: 'Automation test Segment',
  campaignNamePrefix: 'Automation test ',
  testMobileNumber: '918552078787',
  senderLabel: 'atac prod (917391074276)',
  templateLabel: 'moengage_text_eng_atac_prod (EN)',
  statsSearchNumber: '8552078787',
  statsTemplateName: 'moengage_text_eng_atac_prod',
};

const whatsappData = {
  profileDirName: 'whatsapp-profile',
  url: 'https://web.whatsapp.com/',
};

const widgetData = {
  /** DLPLroomCreationUat – public blog page hosting the Chat360 widget */
  url: 'https://dlpltest.blogspot.com/',
  roomsToCreate: 10,
  menuOptions: ['My Reports', 'Upload Prescription', 'Book A Test', 'Tests & Packages', 'Nearby Center'],
};

module.exports = { campaignData, webhookData, moengageData, whatsappData, widgetData };
