'use strict';
/**
 * WhatsApp template scenarios – the (category, type) matrix of WhatsappTemplate.java.
 * `smoke: true` marks the ones listed in smoke.xml (<include name="createMarketingTextTemplate"/> …).
 */
const MARKETING = 'Marketing';
const UTILITY = 'Utility';
const AUTHENTICATION = 'Authentication';

const TEXT = 'Text';
const DOCUMENT = 'Document';
const IMAGE = 'Image';
const VIDEO = 'Video';
const CAROUSEL = 'Carousel';

const templateScenarios = [
  { method: 'createMarketingTextTemplate', category: MARKETING, type: TEXT, smoke: true },
  { method: 'createMarketingDocumentTemplate', category: MARKETING, type: DOCUMENT },
  { method: 'createMarketingImageTemplate', category: MARKETING, type: IMAGE },
  { method: 'createMarketingVideoTemplate', category: MARKETING, type: VIDEO },
  { method: 'createMarketingCarouselTemplate', category: MARKETING, type: CAROUSEL },
  { method: 'createUtilityTextTemplate', category: UTILITY, type: TEXT, smoke: true },
  { method: 'createUtilityDocumentTemplate', category: UTILITY, type: DOCUMENT },
  { method: 'createUtilityImageTemplate', category: UTILITY, type: IMAGE },
  { method: 'createUtilityVideoTemplate', category: UTILITY, type: VIDEO },
  { method: 'createAuthenticationTextTemplate', category: AUTHENTICATION, type: TEXT, smoke: true },
].map((s) => ({ ...s, name: `Templates | Create ${s.category} ${s.type} Template` }));

/** Names of the sample media files that exist in the "AT Test Data" folder of the media picker. */
const sampleMedia = {
  image: 'sampleimage1mb',
  video: 'SampleVideo_1280x720_5mb',
  document: 'samplepdf',
};

/** Static values typed into the carousel template. */
const carouselData = {
  quickReplyLabel: 'Quick Reply',
  urlLabel: 'Visit Website',
  urlLink: 'https://meet.google.com/mzy-twkw-rzg',
};

/** Parameter placeholders typed into "Body Params" / button params. */
const bodyParams = { index1: 'UserName', index2: 'UserEmail', authIndex1: 'user1', authButton: 'Copy OTP' };

module.exports = { templateScenarios, sampleMedia, carouselData, bodyParams, MARKETING, UTILITY, AUTHENTICATION, TEXT, DOCUMENT, IMAGE, VIDEO, CAROUSEL };
