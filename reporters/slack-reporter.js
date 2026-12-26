'use strict';
/**
 * Slack reporter – port of `SlackNotifier` + the summary part of `suiteListener` / `CustomTestNGReporter`.
 *
 * Posts a single summary message when the run finishes. It is OFF by default
 * (SLACK_NOTIFICATION_ENABLED=true  ==  -Dslack=true) and silently does nothing without SLACK_WEBHOOK_URL.
 * Always prints a console summary so CI logs have a quick overview.
 *
 * Playwright custom-reporter docs: https://playwright.dev/docs/test-reporters#custom-reporters
 */
const { getDataProperty, getCurrentEnvironment, getBaseUrl } = require('../config/environment');
const { FrameworkConstants } = require('../config/constants');

function isValidWebhookUrl(rawUrl) {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(String(rawUrl));
    if (parsed.protocol === 'https:') return true;
    return parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
  } catch (_) {
    return false;
  }
}

class SlackReporter {
  constructor() {
    this.results = [];
    this.startTime = Date.now();
    this.isListOnly = process.argv.includes('--list');
  }

  printsToStdio() {
    return false; // let the `list` reporter keep owning stdout
  }

  onBegin(config, suite) {
    this.startTime = Date.now();
    this.totalPlanned = suite.allTests().length;
  }

  onTestEnd(test, result) {
    if (this.isListOnly) return;
    // keep only the final attempt of each test
    const isFinal =
      result.status === 'passed' ||
      result.status === 'skipped' ||
      result.status === 'interrupted' ||
      result.retry >= test.retries;
    if (!isFinal) return;
    this.results.push({
      title: (test.titlePath().length > 3 ? test.titlePath().slice(3) : test.titlePath().slice(2)).join(' › '),
      file: test.location.file.split(/[\\/]tests[\\/]/).pop(),
      status: result.status,
      expected: test.expectedStatus,
      flaky: result.status === test.expectedStatus && result.status !== 'skipped' && result.retry > 0,
      duration: result.duration,
      error: result.error && result.error.message ? result.error.message.split('\n')[0] : undefined,
    });
  }

  async onEnd(result) {
    if (this.isListOnly) return;
    const passed = this.results.filter((r) => r.status === r.expected && r.status !== 'skipped');
    const failed = this.results.filter((r) => r.status !== r.expected && r.status !== 'skipped');
    const skipped = this.results.filter((r) => r.status === 'skipped');
    const flaky = this.results.filter((r) => r.flaky);
    const seconds = Math.round((Date.now() - this.startTime) / 1000);

    // eslint-disable-next-line no-console
    console.log(
      `\n[summary] ${passed.length} passed, ${failed.length} failed, ${skipped.length} skipped, ${flaky.length} flaky ` +
        `in ${seconds}s (env=${getCurrentEnvironment()}, overall=${result.status})`,
    );

    if (process.env.SELFTEST === 'true') return;
    const enabled = FrameworkConstants.SLACK_NOTIFICATION_ENABLED;
    const webhookUrl = getDataProperty('slack.webhook.url');
    if (!enabled || !isValidWebhookUrl(webhookUrl)) return;

    const ok = failed.length === 0 && result.status === 'passed';
    const failureLines = failed
      .slice(0, 10)
      .map((f) => `• ${f.title}${f.error ? ` — ${f.error.slice(0, 140)}` : ''}`)
      .join('\n');

    const payload = {
      attachments: [
        {
          color: ok ? '#2eb886' : '#e01e5a',
          title: `Chat360 Playwright run ${ok ? 'PASSED ✅' : 'FAILED ❌'}`,
          text: failureLines || undefined,
          fields: [
            { title: 'Environment', value: `${getCurrentEnvironment()} (${getBaseUrl()})`, short: false },
            { title: 'Passed', value: String(passed.length), short: true },
            { title: 'Failed', value: String(failed.length), short: true },
            { title: 'Skipped', value: String(skipped.length), short: true },
            { title: 'Flaky', value: String(flaky.length), short: true },
            { title: 'Duration', value: `${seconds}s`, short: true },
            { title: 'Build', value: process.env.GITHUB_RUN_ID || process.env.BUILD_URL || 'local', short: true },
          ],
          ts: Math.floor(Date.now() / 1000),
        },
      ],
    };

    try {
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10_000),
      });
      // eslint-disable-next-line no-console
      console.log(`[slack] notification ${response.ok ? 'sent' : `failed (${response.status})`}`);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn(`[slack] could not send notification: ${error.message}`);
    }
  }
}

module.exports = SlackReporter;
