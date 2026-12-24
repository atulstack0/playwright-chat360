'use strict';
/**
 * ExecutionLogger – port of `TemplateCreationCsvLogger`, and the file based part of
 * `ExecutionReportXlsx` (campaign / template audit trail).
 *
 * Why CSV only?  The Java framework additionally pushed rows to XLSX and Google
 * Sheets (needs a service-account key that was committed to the repo). Writing
 * plain CSV keeps the framework dependency-free; the `log*` functions are the
 * single extension point if a Sheets / DB sink is needed again.
 *
 * Writes are synchronous appends, so rows from parallel workers never interleave
 * inside a line.
 */
const fs = require('fs');
const path = require('path');
const { PATHS } = require('../config/constants');
const logger = require('./logger');

const OUTPUT_DIR = path.resolve(__dirname, '..', PATHS.EXECUTION_LOG_DIR);

function timestamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`;
}

function escapeCsv(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  const needsQuotes = /[",\r\n]/.test(text);
  const escaped = text.replace(/"/g, '""');
  return needsQuotes ? `"${escaped}"` : escaped;
}

function appendRow(fileName, header, columns) {
  try {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
    const file = path.join(OUTPUT_DIR, fileName);
    const needsHeader = !fs.existsSync(file);
    const lines = [];
    if (needsHeader) lines.push(header);
    lines.push(columns.map(escapeCsv).join(','));
    fs.appendFileSync(file, lines.join('\n') + '\n', 'utf8');
  } catch (error) {
    logger.error('Failed to write {}: {}', fileName, error.message);
  }
}

/** TemplateCreationCsvLogger.log(env, templateName, category, type) */
function logTemplate(environment, templateName, category, type) {
  appendRow('TemplateCreations.csv', 'Timestamp,Environment,Template Name,Category,Type', [
    timestamp(),
    environment,
    templateName,
    category,
    type,
  ]);
}

/** ExecutionReportXlsx.logCampaign(env, campaign, template, recipientsFile, status) */
function logCampaign(environment, campaignName, templateName, recipientsFile, status) {
  appendRow('CampaignLaunches.csv', 'Timestamp,Environment,Campaign Name,Template,Recipients File,Status', [
    timestamp(),
    environment,
    campaignName,
    templateName,
    recipientsFile,
    status,
  ]);
}

module.exports = { logTemplate, logCampaign, escapeCsv };
