# Chat360 – Playwright (JavaScript) Automation Framework

Playwright port of the Selenium 4 / TestNG / Maven framework (`atulstack0/chat360`).
Same Page-Object architecture, same test names, same test data – faster, less flaky, easier to debug.

| | Selenium (before) | Playwright (now) |
|---|---|---|
| Runner | TestNG 7 + Maven profiles | `@playwright/test` + npm scripts / tags |
| Waits | implicit 20 s + WebDriverWait + FluentWait + `Thread.sleep` | auto-waiting, web-first assertions (`expect(...)`), no sleeps |
| Driver management | WebDriverManager / chromedriver | bundled browsers (`playwright install`) |
| Parallelism | `parallel="tests" thread-count=20` (one browser per class) | `fullyParallel` + workers, isolated BrowserContexts |
| Retry | `RetryAnalyzer` (max 2) | `retries: 2` (per-suite overrides) |
| Reports | ExtentReports + TestNG XML + Slack | Real-Time SSE Dashboard (`Chat360 \| Ultimate Dashboard`) + HTML + JUnit + JSON + Slack reporter, trace/video/screenshot on failure |
| Config / secrets | `config.properties` + `C:\data.properties` | `config/environment.js` + `.env` / CI secrets |
| API tests | Rest-Assured | Playwright `request` |

---

## 1. Quick start

```bash
cd playwright-chat360
npm install
npm run install:browsers          # downloads Chromium + Firefox (CI: npm run install:browsers:ci)
cp .env.example .env              # then fill in credentials
npm run test:selftest             # optional – proves the framework works (no network/credentials needed)
npm run test:smoke                # ~ mvn -PSmoke test
npm run report                    # open the HTML report
```

Requires **Node.js ≥ 18**. No Java, Maven or driver binaries.

## 2. Running tests

| Maven profile | npm script | Notes |
|---|---|---|
| `-PSmoke` | `npm run test:smoke` | tests tagged `@smoke` (same set as `smoke.xml`) |
| `-PRegression` / `-POverall` | `npm run test:regression` / `npm run test:overall` | `PROFILE=regression` (excludes `@utility`, `@whatsapp`, `@manual`, `@moengage`; see also `test:regression:headed`, `test:regression:headless`, `test:regression:all`, `test:regression:staging`, `test:regression:production`, `test:regression:list`) |
| `-PLogin` | `npm run test:login` | |
| `-PSingleLoginTest` | `npm run test:single-login` | |
| `-PCampaign` | `npm run test:campaign` | campaign + super-admin deduction |
| `-PTemplates` | `npm run test:templates` | |
| `-PDeleteTemplate` | `npm run test:delete-template` | |
| `-PWebhook` | `npm run test:webhook` | |
| `-PMoengage` | `npm run test:moengage` | needs MoEngage + Gmail OTP env vars |
| `-PLiveChat` | `npm run test:livechat` | |
| `-PWhatsappMsgSend` | `npm run test:whatsapp` | headed, 1 worker, QR scan on first run |
| `-Denv=staging` | `npm run test:staging` (or `ENV=staging …`) | default env = `production` (as in `FrameworkConstants`) |
| `-Dbrowser=Firefox` | `npm run test:firefox` / `BROWSER=all` | |
| `-Dheadless=true` | `HEADLESS=true npm test` | headless is the default on CI |
| `-Dtest=LoginTest#testValidLogin` | `npx playwright test tests/login -g "Valid Login"` | |
| `-Dslack=true` | `SLACK_NOTIFICATION_ENABLED=true` + `SLACK_WEBHOOK_URL` | |

Handy extras: `npm run dashboard` (real-time SSE monitoring UI at `http://127.0.0.1:4360`), `npm run history:import` (one-time Selenium `execution-history.json` import), `npm run report:html` (Playwright HTML report), `npm run test:ui` (watch mode UI), `npm run test:debug` (inspector), `npm run codegen` (record selectors),
`npx playwright show-trace test-results/<test>/trace.zip`.

### Real-Time Monitoring Dashboard

Start the zero-dependency live dashboard server before (or alongside) any Playwright run:

```bash
npm run dashboard                 # http://127.0.0.1:4360  (override port with DASHBOARD_PORT)
npm run test:regression           # updates live in the dashboard via SSE while tests run
```

* **Live streaming**: `reporters/realtime-reporter.js` pushes lifecycle events (`run:begin`, `test:begin`, `test:end`, `log`, `run:error`, `run:end`) to `dashboard/server.js`, which broadcasts over Server-Sent Events (`GET /api/stream`).
* **Resilient persistence**: Every run is stored immutably in `test-output/reporting/runs/<runId>.json`, indexed in `history.json`, and mirrored in `live-state.json` so browser refreshes, server restarts, and offline runs never lose data.
* **Preserved Selenium UI & history**: `dashboard/index.html` retains the `Chat360 | Ultimate Dashboard` design (CRT / Glass / Light themes, Chart.js analytics, audit logs from `CampaignLaunches.csv` & `TemplateCreations.csv`). Run `npm run history:import` to import historical Selenium TestNG records non-destructively (tagged `source: "selenium"`).
* **Security**: `reporters/sanitizer.js` redacts bearer/basic tokens, JWTs, API keys, Slack webhooks, sensitive URL query params, and env secret values before persistence or broadcast. `/api/artifacts` blocks path traversal outside `test-results/` and `playwright-report/`.

## 3. Project layout

```
playwright-chat360/
├── playwright.config.js        pom.xml profiles + testng.xml + DriverFactory + Extent wiring
├── config/
│   ├── environment.js          ConfigReader  (config.properties inlined, data.properties -> env vars)
│   └── constants.js            FrameworkConstants (timeouts in ms, paths, messages, template texts)
├── fixtures/index.js           BaseTest: lifecycle logging, `authedTest`, `useSharedPage()`, TestContext
├── pages/                      Page Objects (PageFactory -> Locators)
│   ├── BasePage.js             Helper.java WebDriver utilities (safeClick, waitUntil, …)
│   ├── LoginPage / CampaignPage / TemplatePage / WebhookPage / SuperAdminPage /
│   │   BotsPage / MoengagePage / LiveChatPage
├── flows/campaign-flow.js      steps shared by campaign + deduction specs
├── api/chat360-api.js          Rest-Assured classes -> AuthApi, RoomApi
├── data/                       test data (login matrix, template matrix, campaign/webhook/… values, xlsx/csv files)
├── utils/                      logger, helpers, login-helper, gmail-otp, execution-logger, time-format, test-context
├── dashboard/
│   ├── server.js               Zero-dependency HTTP + SSE server (live stream, history, compare, safe artifacts)
│   └── index.html              Chat360 | Ultimate Dashboard (CRT/Glass/Light themes, Chart.js, live monitor)
├── reporters/
│   ├── realtime-reporter.js    Custom Playwright reporter (live SSE + atomic persistence)
│   ├── history-store.js        Run history, comparison & Selenium importer (test-output/reporting/)
│   ├── sanitizer.js            Secret/token/cookie/URL query-param redaction
│   └── slack-reporter.js       SlackNotifier + suite summary
├── scripts/
│   └── import-selenium-history.js  CLI importer for Selenium execution-history.json
├── tests/                      one spec per Selenium test class
│   ├── login/ bot/ campaign/ superadmin/ templates/ webhook/ livechat/ moengage/ whatsapp/
│   └── _selftest/              framework self-test + mock Chat360 server (opt-in)
└── docs/MIGRATION.md           class-by-class mapping, differences, known gaps
```

## 4. Configuration

All switches live in `.env` (see `.env.example`). Every key that used to be in `data.properties` maps to an environment variable by upper-casing it:
`chat360.atac.email` → `CHAT360_ATAC_EMAIL`, `production.chat360.superadmin.password` → `PRODUCTION_CHAT360_SUPERADMIN_PASSWORD`.
Alternatively `DATA_FILE=/path/to/data.properties` loads the old file unchanged.
`CHAT360_URL` overrides the base URL of the selected `ENV` (custom deployments).

Missing secrets fail fast with a message naming the exact variable (no more `NullPointerException`).

## 5. Writing tests

```js
const { test, expect } = require('../../fixtures');          // plain test: fresh browser context per test
const { authedTest } = require('../../fixtures');            // logged in once per worker (storageState)
const { useSharedPage } = require('../../fixtures');         // one browser for a chained (serial) describe
```

* **Independent tests** → `test` / `authedTest`; they run in parallel.
* **Chained tests** (Selenium `dependsOnMethods`) →
  ```js
  test.describe.configure({ mode: 'serial' });
  const session = useSharedPage();                   // @BeforeClass driver; trace + screenshots on failure
  test('step 1', async () => { await new LoginPage(session.page)… });
  ```
* **Page objects** extend `BasePage`. Locators are created in the constructor; XPaths were kept 1:1 from Selenium
  (`this.el(xpath)` returns the *first* match like `findElement`). Prefer `getByRole` / `data-testid` for new code.
* **No `sleep`.** Use `expect(locator).toBeVisible()`, `expect.poll(...)`, or `basePage.waitUntil(...)`.
* **Logging**: `logger.info('Created {} in {}s', name, secs)` (same `{}` style as Log4j) → console + `logs/automation.log`.
* **Tags**: `test('name', { tag: ['@smoke', '@login'] }, …)` → `--grep @smoke`.

## 6. Error handling & debugging

* Failure artefacts are automatic: screenshot, video and **trace** (`retain-on-failure`) – open with `npx playwright show-trace`.
* Shared-session suites attach a screenshot of every open tab and a per-test trace chunk to the report on failure.
* `safeClick` retries with a DOM click when an overlay intercepts (Helper.safeClickElement parity); `logger.logException`
  records stack traces; `TemplatePage.templateApproval` exposes the final approval status as a test annotation.
* Slack: `SLACK_NOTIFICATION_ENABLED=true` + `SLACK_WEBHOOK_URL` posts a run summary (pass/fail/flaky counts, first failures).

## 7. Performance notes

1. No browser start-up per class – contexts are ~50× cheaper than `new ChromeDriver()`.
2. Login once per worker (`authedTest`) instead of once per class/test.
3. The 10 template scenarios (previously serial, ~minutes each because of approval polling) now run across workers.
4. Fixed `Thread.sleep`s (≈ 40 seconds in the webhook/live-chat flows alone) were replaced by auto-waits.
5. `getLoginStatus` races "toast" vs "redirected to /home" instead of always waiting 10 s on success.
6. Room creation utilities use the API `request` fixture (no browser at all).
7. Tune with `WORKERS=8`; shard on CI with `--shard=1/4`.

## 8. CI

* `.github/workflows/playwright.yml` – smoke on every push/PR, regression on `main`, report + traces uploaded as artefacts
  (copy it to the repository root `.github/workflows/` and adjust `working-directory`).
* `Jenkinsfile` – parameterised pipeline (`TEST_SUITE`, `ENV`, `BROWSER`) publishing the HTML + JUnit results.

## 9. Security checklist (found while migrating)

The Selenium repository contains (by file name – they were intentionally not opened/copied): `src/main/resources/client_secret.json`,
`tokens/StoredCredential`, `config/google-service-account.json`, a Google-Sheet id, and `RoomResolveAPI` embeds a bearer-token literal.
If those are real credentials, **rotate them and purge them from git history**. This framework keeps every secret in `.env` / CI secrets.

See [`docs/MIGRATION.md`](docs/MIGRATION.md) for the class-by-class mapping and the list of deliberate differences.
