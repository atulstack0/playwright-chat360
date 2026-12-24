'use strict';
/**
 * TestContext – port of `io.chat360.Context.TestContext` / `TestContextManager`.
 *
 * The Java version was a ThreadLocal singleton. Playwright runs each test in an
 * isolated worker with its own fixtures, so the context is simply created per test
 * by the `testContext` fixture (see fixtures/index.js) – no thread-locals needed.
 */
class TestContext {
  constructor() {
    this.accessToken = null;
    this.refreshToken = null;
    this.userId = null;
    this.userEmail = null;
    this.userJson = null;
    this.authResponseBody = null;

    this.roomId = null;
    this.messageId = null;
    this.endUserNumber = null;
  }
}

module.exports = { TestContext };
