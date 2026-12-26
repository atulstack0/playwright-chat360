'use strict';
/**
 * LoggerUtil – port of `io.chat360.utils.logging.LoggerUtil` (Log4j2).
 *
 *  • Same API surface (info/debug/warn/error/enter/exit/logException/logStructured)
 *  • Same `{}` placeholder style:  logger.info('Waiting for {} ({}s)', name, 5)
 *  • Writes to the console AND to `logs/automation.log` (the Log4j RollingFile equivalent)
 *  • Tags every line with the Playwright worker index so parallel runs stay readable
 *  • `step()` wraps `test.step` – steps show up in the HTML report, traces and Slack summary
 *
 * Log level is controlled by LOG_LEVEL (trace|debug|info|warn|error), default "info".
 */
const fs = require('fs');
const path = require('path');

const LEVELS = { trace: 0, debug: 1, info: 2, warn: 3, error: 4 };
const ACTIVE_LEVEL = LEVELS[String(process.env.LOG_LEVEL || 'info').toLowerCase()] ?? LEVELS.info;
const LOG_DIR = path.resolve(__dirname, '..', 'logs');
const LOG_FILE = path.join(LOG_DIR, 'automation.log');
const MAX_LOG_BYTES = 5 * 1024 * 1024; // 5 MB simple rotation

let dirReady = false;
function ensureLogDir() {
  if (dirReady) return;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    dirReady = true;
  } catch (_) {
    /* logging must never break a test */
  }
}

function rotateLogIfNeeded() {
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size >= MAX_LOG_BYTES) {
      fs.renameSync(LOG_FILE, `${LOG_FILE}.1`);
    }
  } catch (_) {
    /* rotation is best-effort – never break a test */
  }
}

/** Replaces `{}` placeholders sequentially, mirroring SLF4J/Log4j formatting. */
function format(message, args) {
  let i = 0;
  const text = String(message).replace(/\{\}/g, () => (i < args.length ? stringify(args[i++]) : '{}'));
  return i < args.length ? `${text} ${args.slice(i).map(stringify).join(' ')}` : text;
}

function stringify(value) {
  if (value instanceof Error) return value.stack || value.message;
  if (typeof value === 'object' && value !== null) {
    try {
      return JSON.stringify(value);
    } catch (_) {
      return String(value);
    }
  }
  return String(value);
}

function write(level, message, args) {
  if (LEVELS[level] < ACTIVE_LEVEL) return;
  const worker = process.env.TEST_WORKER_INDEX !== undefined ? `w${process.env.TEST_WORKER_INDEX}` : 'main';
  const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} [${worker}] ${format(message, args)}`;
  // eslint-disable-next-line no-console
  (level === 'error' ? console.error : level === 'warn' ? console.warn : console.log)(line);
  try {
    ensureLogDir();
    rotateLogIfNeeded();
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch (_) {
    /* ignore */
  }
}

const logger = {
  trace: (msg, ...args) => write('trace', msg, args),
  debug: (msg, ...args) => write('debug', msg, args),
  info: (msg, ...args) => write('info', msg, args),
  warn: (msg, ...args) => write('warn', msg, args),
  error: (msg, ...args) => write('error', msg, args),

  /** Method entry/exit tracing (LoggerUtil.enter / exit) */
  enter: (method, ...params) => write('debug', '→ {}({})', [method, params.map(stringify).join(', ')]),
  exit: (method, result) => write('debug', '← {}{}', [method, result === undefined ? '' : ` = ${stringify(result)}`]),

  /** LoggerUtil.logException – message + full stack trace */
  logException(context, error) {
    write('error', '{} | {}: {}', [context, error && error.name, error && error.message]);
    if (error && error.stack) write('debug', error.stack, []);
  },

  /** LoggerUtil.logStructured("INFO", "Title", "key", value, ...) */
  logStructured(level, title, ...keyValues) {
    const pairs = [];
    for (let i = 0; i < keyValues.length; i += 2) pairs.push(`${keyValues[i]}=${stringify(keyValues[i + 1])}`);
    write(String(level).toLowerCase(), '[{}] {}', [title, pairs.join(' | ')]);
  },

  /**
   * Runs `body` inside a Playwright `test.step` (if called from a test) so the step
   * appears in the HTML report / trace viewer; falls back to a plain call otherwise.
   */
  async step(name, body) {
    let test;
    try {
      ({ test } = require('@playwright/test'));
    } catch (_) {
      /* not available */
    }
    write('info', '▶ {}', [name]);
    let insideTest = false;
    if (test && typeof test.info === 'function') {
      try {
        test.info();
        insideTest = true;
      } catch (_) {
        insideTest = false;
      }
    }
    if (insideTest && typeof test.step === 'function') {
      return test.step(name, body);
    }
    return body();
  },
};

module.exports = logger;
