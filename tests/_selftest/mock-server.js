'use strict';
/**
 * Tiny mock of the Chat360 web app + API used ONLY by the framework self-test (tests/_selftest).
 * Lets maintainers prove that fixtures, page objects, API helpers and reporters still work after a
 * Playwright / Node upgrade – no network, no credentials, no production data.
 *
 *   SELFTEST=true npx playwright test tests/_selftest        (see `npm run test:selftest`)
 */
const http = require('http');

const { PORT, VALID_EMAIL, VALID_PASSWORD } = require('./mock-constants');

let lastWebhookPayload = null;

const html = (body, script = '') =>
  `<!doctype html><html><head><meta charset="utf-8"><title>Mock Chat360</title></head><body>${body}<script>${script}</script></body></html>`;

const LOGIN_PAGE = html(
  `<form onsubmit="return false">
     <input name="email" placeholder="email">
     <input name="password" type="password" placeholder="password">
     <p class="ml-2.5 mt-1 text-xs text-red-500" id="err" hidden></p>
     <button type="submit">Login</button>
   </form>
   <div id="toasts"></div>`,
  `
  const $ = (s) => document.querySelector(s);
  $('button[type=submit]').addEventListener('click', () => {
    const email = $('input[name=email]').value, pw = $('input[name=password]').value;
    $('#err').hidden = true; $('#toasts').innerHTML = '';
    if (!email.includes('@')) { $('#err').textContent = 'Invalid email address'; $('#err').hidden = false; return; }
    if (email === '${VALID_EMAIL}' && pw === '${VALID_PASSWORD}') {
      localStorage.setItem('token', 'mock-token');
      setTimeout(() => { location.href = '/home'; }, 300);   // success = redirect, no toast
    } else {
      $('#toasts').innerHTML = '<div class="mantine-Notification-description">Invalid Credentials.</div>';
    }
  });`,
);

const HOME_PAGE = html(
  '<h1>Mock Home</h1>',
  "if (!localStorage.getItem('token')) location.replace('/login');",
);

const PLAYGROUND_PAGE = html(
  `<button id="late" hidden>Late button</button>
   <button id="disabled" disabled>Disabled button</button>
   <button id="covered">Covered button</button>
   <div id="cover" style="position:fixed;inset:0;background:transparent;z-index:9"></div>
   <div role="dialog" id="normal-modal">Normal modal dialog</div>
   <span id="count">0</span>`,
  `
  setTimeout(() => { document.getElementById('late').hidden = false; }, 600);
  document.getElementById('covered').addEventListener('click', () => {
    const c = document.getElementById('count'); c.textContent = String(Number(c.textContent) + 1);
  });`,
);

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => (data += chunk));
    req.on('end', () => resolve(data));
  });
}

const server = http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  const json = (status, payload) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  };

  if (req.method === 'POST' && url === '/api/auth/login') {
    let body;
    try {
      body = JSON.parse((await readBody(req)) || '{}');
    } catch (_) {
      return json(400, { detail: 'invalid json' });
    }
    if (body.email === VALID_EMAIL && body.password === VALID_PASSWORD) {
      return json(200, { access: 'access-token', refresh: 'refresh-token', user: { id: 7, email: body.email } });
    }
    return json(401, { detail: 'bad credentials' });
  }

  if (req.method === 'POST' && url === '/webhook/whatsapp/Chat360WhatsappView') {
    try {
      lastWebhookPayload = JSON.parse((await readBody(req)) || '{}');
    } catch (_) {
      return json(400, { detail: 'invalid json' });
    }
    return json(200, { entry: [{ changes: [{ value: { roomId: 'room-123' } }] }] });
  }

  if (req.method === 'GET' && url === '/__last-webhook') return json(200, lastWebhookPayload);

  res.writeHead(200, { 'Content-Type': 'text/html' });
  if (url.startsWith('/login')) return res.end(LOGIN_PAGE);
  if (url.startsWith('/home')) return res.end(HOME_PAGE);
  if (url.startsWith('/playground')) return res.end(PLAYGROUND_PAGE);
  return res.end(html('<h1>Mock</h1>'));
});

server.listen(PORT, '127.0.0.1', () => console.log(`[mock-server] listening on http://127.0.0.1:${PORT}`)); // eslint-disable-line no-console
