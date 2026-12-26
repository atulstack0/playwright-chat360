# Selenium → Playwright migration notes

## 1. Class-by-class mapping

| Selenium (Java) | Playwright (JS) | Notes |
|---|---|---|
| `base/BaseTest` | `fixtures/index.js` | `@BeforeClass/@AfterClass` → fixtures / `useSharedPage()`; `@BeforeMethod/@AfterMethod` → auto fixture `_lifecycle`; screenshot-on-failure → built-in + shared-session hook |
| `utils/DriverFactory`, `WebDriverManager` | `playwright.config.js` `projects` | chrome / firefox / edge via `BROWSER` |
| `utils/config/ConfigReader` | `config/environment.js` | same keys (`staging.url`, `login.path`, …) |
| `utils/constants/FrameworkConstants` | `config/constants.js` | `Duration` → ms, lazy credential getters |
| `utils/helpers/Helper` | `pages/BasePage.js` (+ `utils/helpers.js` for pure helpers) | see mapping table at the top of `BasePage.js` |
| `utils/helpers/LoginHelper` | `utils/login-helper.js` | + `ensureLoggedIn` |
| `pages/LoginPage` | `pages/LoginPage.js` | |
| `pages/CampaignPage` | `pages/CampaignPage.js` | |
| `pages/TemplatePage`, `Tempalate_Locators` | `pages/TemplatePage.js` | `Tempalate_Locators` is an older, unused duplicate of the campaign wizard locators – not ported |
| `pages/WebhookPage` + inline steps | `pages/WebhookPage.js` | |
| `pages/SuperAdminPage` | `pages/SuperAdminPage.js` | |
| `pages/MoengagePage` | `pages/MoengagePage.js` | |
| `pages/livechatPage` | `pages/LiveChatPage.js` | only members used by tests are ported |
| `pages/homePage` | – | empty class |
| inline locators in `BotVisible` | `pages/BotsPage.js` | |
| `api/*` (Rest-Assured) | `api/chat360-api.js` | hard-coded bearer token removed |
| `Context/TestContext*` | `utils/test-context.js` + `testContext` fixture | no ThreadLocal needed |
| `utils/GmailOTPReader` | `utils/gmail-otp.js` | refresh-token auth, polling |
| `utils/TemplateCreationCsvLogger`, `ExecutionReportXlsx`, `GoogleSheetsLogger` | `utils/execution-logger.js` | CSV only (see §3) |
| `utils/TimeFormatCoveterToMoengage` | `utils/time-format.js` | |
| `utils/logging/LoggerUtil` | `utils/logger.js` | |
| `utils/retry/RetryAnalyzer`, `RetryTransformer` | `retries` in config | |
| `utils/retry/AdvancedDeleteTemplateRetryAnalyzer` | `test.describe.configure({ retries: 1 })` | cannot filter by exception type in Playwright |
| `utils/reporters/SlackNotifier` | `reporters/slack-reporter.js` | |
| `utils/reporters/ExtentManager/ExtentLogger/suiteListener/…`, `ReportIndexGenerator`, `ExecutionHistoryManager` | `reporters/realtime-reporter.js`, `reporters/history-store.js`, `reporters/sanitizer.js`, `dashboard/server.js`, `dashboard/index.html`, Playwright HTML/JUnit/JSON reporters | Real-time SSE monitoring dashboard preserving the original `Chat360 \| Ultimate Dashboard` UI + immutable run history & artifact archival (`test-output/reporting/`) + Selenium history import (`npm run history:import`) |
| `hooks/Hooks` (Cucumber) | – | unused (no feature files) |
| `testsuites/*.xml` | tags + npm scripts + `playwright.config.js` | |

## 2. Test mapping

| TestNG class | Spec | Tests |
|---|---|---|
| `LoginTest` | `tests/login/login.spec.js` | 5 (data-driven) + 1 skipped (`testLoginWithRecaptcha` was never a `@Test`) |
| `BotVisible` | `tests/bot/bot-visible.spec.js` | 1 |
| `CampaignTests` | `tests/campaign/campaign.spec.js` | 8, serial |
| `CampaignDeductionTest` | `tests/superadmin/campaign-deduction.spec.js` | 1 |
| `WhatsappTemplate` | `tests/templates/whatsapp-template.spec.js` | 1 login + 10 creations |
| `DeleteTemplate` | `tests/templates/delete-template.spec.js` | 1 |
| `WebhookTest` | `tests/webhook/webhook.spec.js` | 1 |
| `liveChatTest` | `tests/livechat/live-chat.spec.js` | 10, serial |
| `roomCreation` (main only) | `tests/livechat/room-creation.spec.js` | N (API) – `@utility` |
| `DLPLroomCreationUat` | `tests/livechat/dlpl-room-creation.spec.js` | N – `@utility` |
| `MoengageCamp` | `tests/moengage/moengage-campaign.spec.js` | 4, serial |
| `WhatsappLogin` | `tests/whatsapp/whatsapp-send.spec.js` | 1 + contacts – `@whatsapp` |

Tags: `@smoke` reproduces `smoke.xml` (Template login + marketing/utility/authentication text, Campaign, Campaign Deduction,
Webhook, Live Chat, valid Login).

## 3. Deliberate differences (read before comparing results)

1. **Assertions where Selenium only logged.** `BotVisible` (≥ 1 bot), `Templates | Login` (URL leaves `/login`),
   MoEngage login (ends on `#/campaigns/all`), webhook delete is now *confirmed*, `DeleteTemplate` waits for the dialog to close.
2. **Template approval** still never fails a test (same as Selenium) but the final status is an annotation in the report.
3. **Super-admin runs in its own browser context** (Selenium re-used the same session in a 2nd tab, which replaced the user's cookies).
4. **Reporting/audit sinks**: ExtentReports, `ReportIndexGenerator`, and execution history are migrated to the zero-dependency real-time SSE dashboard (`npm run dashboard` at `http://127.0.0.1:4360`), `reporters/realtime-reporter.js`, `test-output/reporting/` (with historical Selenium runs imported via `npm run history:import`), plus Playwright's HTML/JSON/JUnit reports and `test-output/execution-logs/*.csv`. XLSX and Google-Sheets sinks remain excluded to keep the repo dependency- and credential-free.
   Re-adding Sheets is a one-function change in `utils/execution-logger.js`.
5. **WhatsApp Web** uses `launchPersistentContext` instead of killing every `chrome.exe` (`taskkill`) – safer and cross-platform.
6. **Gmail OTP** uses an OAuth refresh token from env instead of the interactive consent flow + `tokens/StoredCredential`.
7. **`RoomResolveAPI`** now needs a real token (login API or `CHAT360_ACCESS_TOKEN`) – the Java source contained a truncated literal.
8. **Parallel template creation** relies on each scenario being independent once authenticated.
9. `Tempalate_Locators`, `homePage`, Cucumber `Hooks` and the unused `getChromeOptions` overrides were not ported (dead code).

## 4. Locator strategy

XPaths are intentionally unchanged so that a green Selenium run and a green Playwright run mean the same thing.
Suggested follow-ups (in order of payoff): replace absolute XPaths in `MoengagePage` (`/html/body/div[27]/…`, `//*[@id='react-Connector-Campaign']/…`),
index-based selectors (`(//td[@role='cell'])[4]`, `(//button[@type='button'])[31]`, `tr[4]` in delete-template), and mantine hashed
classes (`mantine-1lmha07`) with `getByRole`, `getByPlaceholder` or `data-testid` attributes added by the front-end team.

## 5. Known limitations / assumptions

* The environment running the original Selenium suite was not available, so the browser-level specs against Chat360 / MoEngage /
  WhatsApp could not be executed here. What *was* verified: all 65 tests are discovered, every module loads, and the framework
  self-test (`npm run test:selftest`, 19 checks incl. real-browser login, safe-click fallback, storageState reuse, shared sessions,
  API layer) passes against a mock server.
* Some steps of the Java source were truncated/hidden in the review (e.g. exact toast assertion in `sendTestMessage`); the Playwright code
  implements the described intent and logs where it is lenient.
* `Helper.randomMessageId/PhoneNumber/Timestamp` bodies were re-implemented from their observable contract.
