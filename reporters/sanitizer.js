'use strict';
/**
 * Sanitizer – ensures passwords, bearer tokens, API keys, cookies, sensitive headers,
 * and sensitive URL query parameters never appear in reports, logs, or SSE streams.
 */

const SENSITIVE_KEY_RE =
  /(pass(word|wd)?|secret|token|authorization|auth[-_]?token|auth[-_]?header|auth[-_]?key|auth[-_]?code|cookie|api[-_]?key|webhook[-_]?url|refresh[-_]?token|client[-_]?secret|\bauth\b)/i;

const SECRET_PATTERNS = [
  // Bearer / Basic tokens
  { re: /(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi, replace: '$1[REDACTED]' },
  { re: /(Basic\s+)[A-Za-z0-9+/=]+/gi, replace: '$1[REDACTED]' },
  // JSON / key=value secrets
  { re: /("(?:password|passwd|secret|access|refresh|access_token|refresh_token|authorization|api_key|apiKey|secretKey|client_secret|webhookUrl)"\s*:\s*")([^"]*)(")/gi, replace: '$1[REDACTED]$3' },
  { re: /((?:password|passwd|token|access_token|refresh_token|api_key|secret|client_secret|signature)=)([^&\s"']+)/gi, replace: '$1[REDACTED]' },
  // Slack webhook URLs
  { re: /https:\/\/hooks\.slack\.com\/services\/[^\s"'<>]+/gi, replace: 'https://hooks.slack.com/services/[REDACTED]' },
  // JWT tokens
  { re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, replace: '[REDACTED_JWT]' },
];

// Cache sensitive env values briefly so sanitizing large run payloads stays sub-10ms
let cachedEnvSecrets = null;
let cachedEnvAt = 0;
function getEnvSecrets() {
  const now = Date.now();
  if (cachedEnvSecrets && now - cachedEnvAt < 5000) return cachedEnvSecrets;
  const list = [];
  for (const [key, val] of Object.entries(process.env)) {
    if (!val || typeof val !== 'string' || val.length < 6) continue;
    if (SENSITIVE_KEY_RE.test(key)) list.push(val);
  }
  cachedEnvSecrets = list;
  cachedEnvAt = now;
  return list;
}

/** Scrubs known secret patterns and any runtime env secret values from a string. */
function redactString(input, maxLen = 8000) {
  if (input === null || input === undefined) return '';
  let text = String(input);

  for (const { re, replace } of SECRET_PATTERNS) {
    text = text.replace(re, replace);
  }

  for (const secret of getEnvSecrets()) {
    if (text.includes(secret)) {
      text = text.split(secret).join('[REDACTED]');
    }
  }

  if (text.length > maxLen) {
    text = text.slice(0, maxLen) + `\n… [truncated ${text.length - maxLen} chars]`;
  }
  return text;
}

/** Masks sensitive query parameters in a URL while preserving scheme, host, and path. */
function sanitizeUrl(rawUrl) {
  if (!rawUrl) return '';
  try {
    const u = new URL(String(rawUrl));
    for (const key of [...u.searchParams.keys()]) {
      if (SENSITIVE_KEY_RE.test(key)) {
        u.searchParams.set(key, '[REDACTED]');
      }
    }
    return u.toString();
  } catch (_) {
    return redactString(rawUrl, 500);
  }
}

/** Strips ANSI escape codes from Playwright error messages/stacks for clean HTML display. */
function stripAnsi(str) {
  if (!str) return '';
  // eslint-disable-next-line no-control-regex
  return String(str).replace(/\u001b\[[0-9;]*[a-zA-Z]/g, '');
}

/** Recursively redacts sensitive object fields before persisting or broadcasting. */
function sanitizeObject(value, depth = 0) {
  if (depth > 8 || value === null || value === undefined) return value;
  if (typeof value === 'string') return redactString(value);
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => sanitizeObject(item, depth + 1));

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SENSITIVE_KEY_RE.test(k) && typeof v === 'string' && v.length > 0) {
      out[k] = '[REDACTED]';
    } else if (k === 'path' && typeof v === 'string' && /^(test-results|playwright-report|test-output\/reporting\/artifacts)\//.test(v)) {
      // Preserve relative artifact paths so screenshot/video/trace links never break
      out[k] = v;
    } else {
      out[k] = sanitizeObject(v, depth + 1);
    }
  }
  return out;
}

module.exports = { redactString, sanitizeUrl, stripAnsi, sanitizeObject };
