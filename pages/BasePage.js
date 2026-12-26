'use strict';
/**
 * BasePage – replaces `io.chat360.utils.helpers.Helper`'s WebDriver utilities
 * (WebDriverWait / FluentWait / safeClick / sendKeysWithClear / scrollTo / …).
 *
 * Mapping cheat-sheet
 * ───────────────────────────────────────────────────────────────────────────
 *  Selenium (Helper)                      Playwright (BasePage)
 *  waitForElementToBeVisible(el)          waitForVisible(target)
 *  waitForElementToBeClickable(el)        waitForClickable(target)   (visible + enabled; click auto-waits too)
 *  safeClickElement(el)                   safeClick(target)          (click → JS-click fallback)
 *  safeClickWithJS(By)                    clickWithJS(target)
 *  sendKeysWithClear(el, text)            type(target, text)
 *  getElementText(el)                     getText(target)
 *  isElementDisplayed(el)                 isDisplayed(target)
 *  waitForElementToDisappear(el)          waitForDisappear(target)
 *  getFluentWait().until(...)             waitUntil(predicate, opts)
 *  Thread.sleep(n)                        (removed – auto-waiting / web-first assertions)
 *  waitForPageLoad / waitForJQueryLoad    waitForPageLoad / waitForNetworkIdle
 *  driver.findElement(By.xpath(x))        el(x)    – first match, like Selenium
 *  driver.findElements(By.xpath(x))       all(x)   – Locator (use .count(), .nth(), .allTextContents())
 *
 * IMPORTANT: Selenium's findElement always returns the FIRST match. Playwright locators are
 * strict (they throw if >1 element matches), so `el()` appends `.first()` to preserve the
 * behaviour of the original XPaths without rewriting every locator.
 */
const { expect, test } = require('@playwright/test');
const { TIMEOUTS, COMMON_LOCATORS } = require('../config/constants');
const logger = require('../utils/logger');
const { sleep } = require('../utils/helpers');

/** Accepts raw XPath ("//div", "(//a)[1]", "./x"), CSS, or an engine-prefixed selector. */
function toSelector(selector) {
  const s = String(selector).trim();
  if (/^(xpath=|css=|text=|id=|role=|data-testid=|internal:)/.test(s)) return s;
  if (s.startsWith('/') || s.startsWith('(') || s.startsWith('./') || s.startsWith('..')) return `xpath=${s}`;
  return s;
}

class BasePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
  }

  // ── Locator factories ─────────────────────────────────────────────────────
  /** First element matching selector (Selenium `findElement` semantics). */
  el(selector, root = this.page) {
    return root.locator(toSelector(selector)).first();
  }

  /** All matching elements (Selenium `findElements` semantics) – returns a Locator. */
  all(selector, root = this.page) {
    return root.locator(toSelector(selector));
  }

  /** Accepts either a selector string or an existing Locator. */
  loc(target) {
    return typeof target === 'string' ? this.el(target) : target;
  }

  // ── Navigation ────────────────────────────────────────────────────────────
  async goto(url, options = {}) {
    logger.info('Navigating to {}', url);
    await this.page.goto(url, { waitUntil: 'load', ...options });
  }

  async refresh() {
    await this.page.reload();
  }

  async goBack() {
    await this.page.goBack();
  }

  async goForward() {
    await this.page.goForward();
  }

  get currentUrl() {
    return this.page.url();
  }

  async title() {
    return this.page.title();
  }

  async waitForUrl(urlOrPattern, timeout = TIMEOUTS.EXPLICIT_WAIT) {
    await this.page.waitForURL(urlOrPattern, { timeout });
  }

  async waitForPageLoad() {
    await this.page.waitForLoadState('load');
  }

  /** Replaces waitForJQueryLoad / waitForFullPageLoad – the app is a React SPA, so wait for network quiet. */
  async waitForNetworkIdle(timeout = TIMEOUTS.LONG_WAIT) {
    await this.page.waitForLoadState('networkidle', { timeout }).catch(() => {
      logger.debug('Network did not become idle within {} ms – continuing', timeout);
    });
  }

  // ── Waits ─────────────────────────────────────────────────────────────────
  async waitForVisible(target, timeout = TIMEOUTS.LONG_WAIT) {
    const locator = this.loc(target);
    await locator.waitFor({ state: 'visible', timeout });
    return locator;
  }

  async waitForPresent(target, timeout = TIMEOUTS.LONG_WAIT) {
    const locator = this.loc(target);
    await locator.waitFor({ state: 'attached', timeout });
    return locator;
  }

  /** visible AND enabled (ExpectedConditions.elementToBeClickable). */
  async waitForClickable(target, timeout = TIMEOUTS.LONG_WAIT) {
    const locator = this.loc(target);
    await locator.waitFor({ state: 'visible', timeout });
    await expect(locator).toBeEnabled({ timeout });
    return locator;
  }

  async waitForDisappear(target, timeout = TIMEOUTS.LONG_WAIT) {
    await this.loc(target).waitFor({ state: 'hidden', timeout });
  }

  /**
   * FluentWait equivalent – polls `predicate` until it returns a truthy value.
   * Exceptions thrown by the predicate are ignored (FluentWait.ignoring(Exception)).
   */
  async waitUntil(predicate, { timeout = TIMEOUTS.FLUENT_WAIT_TIMEOUT, interval = TIMEOUTS.FLUENT_WAIT_POLLING, message = 'Condition not met' } = {}) {
    const deadline = Date.now() + timeout;
    let lastError;
    for (;;) {
      try {
        const result = await predicate();
        if (result) return result;
      } catch (error) {
        lastError = error;
      }
      if (Date.now() >= deadline) {
        throw new Error(`${message} (timeout ${timeout} ms)${lastError ? ` – last error: ${lastError.message}` : ''}`);
      }
      await sleep(interval);
    }
  }

  // ── Actions ───────────────────────────────────────────────────────────────
  /**
   * Regular click with automatic fallback to a DOM `click()` when the element is
   * covered/intercepted (same strategy as Helper.safeClickElement).
   */
  async safeClick(target, { timeout = TIMEOUTS.LONG_WAIT } = {}) {
    const locator = this.loc(target);
    try {
      await locator.click({ timeout });
    } catch (error) {
      const msg = String(error && error.message ? error.message : error);
      const isIntercepted = /intercepts pointer events|obscur|subtree intercepts|receive pointer events/i.test(msg);
      if (!isIntercepted) throw error;
      logger.warn('Regular click intercepted ({}), retrying with JavaScript click', msg.split('\n')[0]);
      await locator.evaluate((node) => {
        if (typeof node.click === 'function') {
          node.click();
        } else {
          const clickable = node.closest('button, a, [role="button"]');
          if (clickable && typeof clickable.click === 'function') clickable.click();
          else node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
        }
      });
    }
  }

  /** Helper.safeClickWithJS(By): wait until attached, then click via the DOM. */
  async clickWithJS(target, timeout = TIMEOUTS.LONG_WAIT) {
    const locator = this.loc(target);
    await locator.waitFor({ state: 'attached', timeout });
    await locator.evaluate((node) => {
      if (typeof node.click === 'function') {
        node.click();
      } else {
        const clickable = node.closest('button, a, [role="button"]');
        if (clickable && typeof clickable.click === 'function') clickable.click();
        else node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      }
    });
  }

  /** Helper.sendKeysWithClear – wait, clear, type. `fill` also dispatches the `input` events React needs. */
  async type(target, text, timeout = TIMEOUTS.LONG_WAIT) {
    const locator = this.loc(target);
    await locator.waitFor({ state: 'visible', timeout });
    await locator.fill(String(text ?? ''));
  }

  /** Types key-by-key (use for masked/auto-complete inputs that react to key events). */
  async typeSlowly(target, text, delay = 25) {
    const locator = this.loc(target);
    await locator.click();
    await locator.pressSequentially(text, { delay });
  }

  async press(target, key) {
    await this.loc(target).press(key);
  }

  async hover(target) {
    await this.loc(target).hover();
  }

  async scrollIntoView(target) {
    await this.loc(target).scrollIntoViewIfNeeded();
  }

  // ── Reads ─────────────────────────────────────────────────────────────────
  async getText(target) {
    return (await this.loc(target).innerText()).trim();
  }

  async getAttribute(target, name) {
    return this.loc(target).getAttribute(name);
  }

  async isDisplayed(target) {
    try {
      return await this.loc(target).isVisible();
    } catch (_) {
      return false;
    }
  }

  async isEnabled(target) {
    try {
      return await this.loc(target).isEnabled();
    } catch (_) {
      return false;
    }
  }

  async exists(target) {
    const locator = typeof target === 'string' ? this.all(target) : target;
    return (await locator.count()) > 0;
  }

  // ── Page-level utilities ──────────────────────────────────────────────────
  /** Closes the "marketing" pop-up that sometimes covers the campaign / live-chat pages. */
  async handleMarketingOverlay() {
    try {
      const closeButton = this.el(COMMON_LOCATORS.MARKETING_OVERLAY_CLOSE_XPATH);
      if (await closeButton.isVisible()) {
        logger.info('Marketing overlay detected, attempting to close...');
        await this.safeClick(closeButton);
        await closeButton.waitFor({ state: 'hidden', timeout: TIMEOUTS.SMALL_WAIT }).catch(() => {});
        logger.info('Marketing overlay closed');
      }
    } catch (error) {
      logger.debug('No marketing overlay handled: {}', error.message);
    }
  }

  /** Helper.checkForCaptcha – marks the running test as *skipped* when a CAPTCHA blocks automation. */
  async checkForCaptcha() {
    logger.info('Checking for CAPTCHA');
    const captchaSelector =
      "//iframe[contains(@src, 'google.com/recaptcha') or contains(@src, 'hcaptcha.com') or contains(@src, 'challenges.cloudflare.com')] | " +
      "//div[contains(@class, 'g-recaptcha') or contains(@class, 'h-captcha') or contains(@class, 'cf-turnstile')]";
    await this.el(captchaSelector)
      .waitFor({ state: 'visible', timeout: TIMEOUTS.SMALL_WAIT })
      .catch(() => {});
    const captchaCount = await this.all(captchaSelector).count();
    const challengeDialogCount = await this.all(
      "//div[@role='dialog'][.//iframe[contains(@src,'recaptcha') or contains(@src,'hcaptcha') or contains(@src,'captcha')] or contains(translate(.,'CAPTCHA','captcha'),'verify you are human') or contains(translate(.,'CAPTCHA','captcha'),'captcha')]",
    ).count();
    if (captchaCount > 0 || challengeDialogCount > 0) {
      logger.error('CAPTCHA detected! Skipping the test.');
      test.skip(true, 'Test skipped because CAPTCHA appeared.');
    }
    logger.info('No CAPTCHA detected. Proceeding with the test.');
  }

  /** Helper.takeScreenshot – stored in the Playwright output dir and attached to the report. */
  async screenshot(name, testInfo) {
    const buffer = await this.page.screenshot({ fullPage: true });
    if (testInfo) await testInfo.attach(name, { body: buffer, contentType: 'image/png' });
    return buffer;
  }
}

module.exports = { BasePage, toSelector };
