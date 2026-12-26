'use strict';
/**
 * Non-destructive CLI importer for Selenium TestNG `execution-history.json`.
 * Preserves every historical execution inside test-output/reporting/ with source="selenium"
 * and never modifies the original Selenium project directory.
 */
const path = require('path');
const { importSeleniumHistory, REPORTING_DIR } = require('../reporters/history-store');

const DEFAULT_PATH = 'C:\\AAATTTTUUUULLL\\Project\\Chat360\\test-output\\Extend-Report\\execution-history.json';
const sourcePath = process.argv[2] || process.env.SELENIUM_HISTORY_PATH || DEFAULT_PATH;

const result = importSeleniumHistory(path.resolve(sourcePath));
// eslint-disable-next-line no-console
console.log(JSON.stringify({ sourcePath, targetStore: REPORTING_DIR, ...result }, null, 2));
if (result.reason === 'File not found') process.exitCode = 1;
