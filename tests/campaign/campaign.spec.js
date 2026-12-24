'use strict';
/**
 * Port of `io.chat360.tests.campaign.CampaignTests`.
 *
 *  • @BeforeClass driver + page objects   ->  useSharedPage() + beforeAll
 *  • dependsOnMethods chain               ->  serial mode (failure skips the remaining steps)
 *  • testName = "…"                       ->  test titles (unchanged)
 */
const { test, expect, useSharedPage } = require('../../fixtures');
const { CampaignFlow } = require('../../flows/campaign-flow');
const { TIMEOUTS } = require('../../config/constants');

const TAGS = ['@campaign', '@smoke', '@regression'];

test.describe('Campaign', () => {
  test.describe.configure({ mode: 'serial', timeout: TIMEOUTS.TEST_TIMEOUT });

  const session = useSharedPage();
  /** @type {CampaignFlow} */
  let flow;

  test.beforeAll(() => {
    flow = new CampaignFlow(session.page);
  });

  test('Campaign | Login to Application', { tag: TAGS }, async () => {
    await flow.performLogin();
  });

  test('Campaign | Navigate To Campaign Page', { tag: TAGS }, async () => {
    await flow.navigateToCampaignPage();
  });

  test('Campaign | Click Create New Campaign Button', { tag: TAGS }, async () => {
    await flow.clickCreateNewCampaign();
  });

  test('Campaign | Fill Campaign Details', { tag: TAGS }, async () => {
    await flow.fillCampaignDetails();
    expect(flow.lastCreatedCampaignName).toBeTruthy();
  });

  test('Campaign | Add Template Message', { tag: TAGS }, async () => {
    await flow.addTemplateMessage();
  });

  test('Campaign | Upload Recipients and Map Parameters', { tag: TAGS }, async () => {
    await flow.userRecipientsSection();
  });

  test('Campaign | Send Test Message', { tag: TAGS }, async () => {
    await flow.verifyTestSection();
  });

  test('Campaign | Review and Launch Campaign', { tag: TAGS }, async () => {
    await flow.verifyScheduleSection();
  });
});
