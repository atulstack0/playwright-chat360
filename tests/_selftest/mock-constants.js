'use strict';
/** Shared by mock-server.js and framework.spec.js (kept separate so importing it never starts a server). */
module.exports = {
  PORT: Number(process.env.SELFTEST_PORT || 47831),
  VALID_EMAIL: 'qa@example.com',
  VALID_PASSWORD: 'secret',
};
