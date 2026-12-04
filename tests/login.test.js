/**
 * Integration tests for user login (POST /login) and the private user page (/users/:username).
 *   - success: 303 See Other to GET /users/{username} with a Better Auth session cookie;
 *   - every rejected login gets the same standard 401 message and no session;
 *   - /users/:username is closed to the public for every HTTP method.
 * Run with: npm test
 */
import { authDb, openEmailLink, setMockUserPassword, sessionCookieForMockUser, startServer, apiClient, TEST_PASSWORD } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { getDevOutbox } = await import('../services/emailService.js');

const STANDARD_REJECTION = {
  success: false,
  data: null,
  error: 'INVALID_CREDENTIALS',
  message: 'Invalid login credentials.',
};

let server;
let api;

/** POST /login without following the redirect. */
const login = (body) =>
  fetch(`${server.baseUrl}/login`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const cookieFrom = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
const sessionsOf = (userId) => authDb.session.filter((s) => s.userId === String(userId)).length;

before(async () => {
  server = await startServer();
  api = apiClient(server.baseUrl);
  await setMockUserPassword(2); // giannis_k (USER)
  await setMockUserPassword(8); // nikos_b (USER, banned in the mock data)
});

after(() => server.close());

describe('POST /login: accepted', () => {
  it('redirects with 303 to GET /users/{username} and sets a secure session cookie', async () => {
    const res = await login({ email: 'giannis.k@gmail.com', password: TEST_PASSWORD });

    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/users/giannis_k');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await res.json(), {
      success: true,
      data: { username: 'giannis_k', role: 'USER', redirectTo: '/users/giannis_k' },
      error: null,
      message: 'Login successful.',
    });

    const [cookie] = res.headers.getSetCookie();
    assert.match(cookie, /^better-auth\.session_token=/);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
  });

  it('accepts the email case-insensitively and with surrounding spaces', async () => {
    const res = await login({ email: '  Giannis.K@GMAIL.com ', password: TEST_PASSWORD });
    assert.equal(res.status, 303);
  });

  it('following the redirect with the session opens the user page', async () => {
    const res = await login({ email: 'giannis.k@gmail.com', password: TEST_PASSWORD });
    const page = await api(res.headers.get('location'), { cookie: cookieFrom(res) });
    const body = await page.json();
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('cache-control'), 'no-store');
    assert.deepEqual(body.data, { id: 2, username: 'giannis_k', email: 'giannis.k@gmail.com', role: 'USER' });
  });

  it('works end to end: sign up -> verify email -> log in -> user page', async () => {
    const email = 'new.member@example.gr';
    const password = 'Festival2026!';
    await api('/usersignup', { method: 'POST', body: { username: 'New_Member', email, password } });

    const beforeVerify = await login({ email, password });
    assert.equal(beforeVerify.status, 401, 'unverified accounts cannot log in');

    const mail = getDevOutbox().filter((m) => m.to === email).at(-1);
    const link = new URL(mail.text.match(/https?:\/\/\S+/)[0]);
    assert.equal((await openEmailLink(api, link)).status, 200);

    const res = await login({ email, password });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/users/new_member');
    const page = await api('/users/new_member', { cookie: cookieFrom(res) });
    assert.equal(page.status, 200);
    assert.equal((await page.json()).data.username, 'new_member');
  });
});

describe('POST /login: rejected (same standard message every time)', () => {
  const rejected = [
    ['wrong password', { email: 'giannis.k@gmail.com', password: 'Wrong-Passw0rd!' }],
    ['unknown email', { email: 'nobody@example.gr', password: TEST_PASSWORD }],
    ['too short password', { email: 'giannis.k@gmail.com', password: 'x' }],
    ['banned account with the right password', { email: 'nikos.b@gmail.com', password: TEST_PASSWORD }],
  ];

  for (const [label, body] of rejected) {
    it(`${label}: 401 with the standard message and no session cookie`, async () => {
      const res = await login(body);
      assert.equal(res.status, 401);
      assert.deepEqual(await res.json(), STANDARD_REJECTION);
      assert.equal(res.headers.getSetCookie().length, 0);
      assert.equal(res.headers.get('location'), null);
    });
  }

  it('unverified account with the right password: standard message, no session', async () => {
    const email = 'not.verified@example.gr';
    await api('/usersignup', { method: 'POST', body: { username: 'not_verified', email, password: 'Festival2026!' } });
    const userId = authDb.user.find((u) => u.email === email).id;

    const res = await login({ email, password: 'Festival2026!' });
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), STANDARD_REJECTION);
    assert.equal(sessionsOf(userId), 0);
  });

  it('refuses extra fields on /login, /password-reset, /password-reset/confirm, and /usersignup/resend-verification', async () => {
    const cases = [
      ['/login', { email: 'giannis.k@gmail.com', password: TEST_PASSWORD, role: 'ADMIN' }],
      ['/password-reset', { email: 'giannis.k@gmail.com', extra: true }],
      ['/password-reset/confirm', { token: 'abc', newPassword: 'NewPassword123!', admin: true }],
      ['/usersignup/resend-verification', { email: 'giannis.k@gmail.com', extra: 1 }],
    ];
    for (const [path, body] of cases) {
      const res = await api(path, { method: 'POST', body });
      assert.equal(res.status, 400, path);
    }
  });

  it('never creates a session for a banned account', () => {
    assert.equal(sessionsOf(8), 0);
  });

  it('returns 400 VALIDATION_ERROR for missing or malformed input', async () => {
    for (const body of [
      {},
      { email: 'giannis.k@gmail.com' },
      { email: 'giannis.k@gmail.com', password: '' },
      { password: TEST_PASSWORD },
      { email: 'not-an-email', password: 'x' },
      { email: 'a@b.gr', password: 123 },
    ]) {
      const res = await login(body);
      assert.equal(res.status, 400);
      assert.equal((await res.json()).error, 'VALIDATION_ERROR');
    }
  });

  it('is protected by the auth rate limiter', async () => {
    const res = await login({});
    assert.match(res.headers.get('ratelimit-policy') ?? '', /q=1000/);
  });
});

describe('POST /login with username', () => {
  it('logs in by username (case-insensitive) and redirects like email login', async () => {
    for (const username of ['giannis_k', 'Giannis_K', '  giannis_k ']) {
      const res = await login({ username, password: TEST_PASSWORD });
      assert.equal(res.status, 303, username);
      assert.equal(res.headers.get('location'), '/users/giannis_k');
      assert.match(res.headers.getSetCookie()[0] ?? '', /^better-auth\.session_token=/);
    }
  });

  const rejected = [
    ['wrong password', { username: 'giannis_k', password: 'Wrong-Passw0rd!' }],
    ['unknown username', { username: 'nobody_here', password: TEST_PASSWORD }],
    ['banned account', { username: 'nikos_b', password: TEST_PASSWORD }],
  ];
  for (const [label, body] of rejected) {
    it(`${label}: the same standard 401 as email login, no session`, async () => {
      const res = await login(body);
      assert.equal(res.status, 401);
      assert.deepEqual(await res.json(), STANDARD_REJECTION);
      assert.equal(res.headers.getSetCookie().length, 0);
    });
  }

  it('unverified account by username: standard 401', async () => {
    await api('/usersignup', { method: 'POST', body: { username: 'unverified_u', email: 'unverified.u@example.gr', password: 'Festival2026!' } });
    const res = await login({ username: 'unverified_u', password: 'Festival2026!' });
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), STANDARD_REJECTION);
  });

  it('requires exactly one of email or username (400)', async () => {
    for (const body of [
      { password: TEST_PASSWORD },
      { email: 'giannis.k@gmail.com', username: 'giannis_k', password: TEST_PASSWORD },
      { username: 'bad name!', password: TEST_PASSWORD },
    ]) {
      const res = await login(body);
      assert.equal(res.status, 400);
      assert.equal((await res.json()).error, 'VALIDATION_ERROR');
    }
  });
});

describe('landing page per role', () => {
  before(async () => {
    await setMockUserPassword(1); // maria (ADMIN)
    await setMockUserPassword(5); // dimos_thessalonikis (PROVIDER)
  });

  it('redirects a PROVIDER to /providers/{providerid} (placeholder page)', async () => {
    const res = await login({ username: 'dimos_thessalonikis', password: TEST_PASSWORD });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/providers/5');
    assert.equal((await res.json()).data.role, 'PROVIDER');

    const page = await api('/providers/5', { cookie: cookieFrom(res) });
    const body = await page.json();
    assert.equal(page.status, 200);
    assert.equal(body.data.placeholder, true);
    assert.equal(body.data.profile.id, 5);
    assert.equal(page.headers.get('cache-control'), 'no-store');
  });

  it('redirects an ADMIN to /admin (placeholder page)', async () => {
    const res = await login({ email: 'maria.admin@panhgyrtzhs.gr', password: TEST_PASSWORD });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/admin');

    const page = await api('/admin', { cookie: cookieFrom(res) });
    const body = await page.json();
    assert.equal(page.status, 200);
    assert.equal(body.data.placeholder, true);
    assert.equal(body.data.profile.role, 'ADMIN');
  });

  it('closes both landing pages to the public for every method (401)', async () => {
    for (const path of ['/providers/5', '/admin']) {
      for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
        const res = await fetch(`${server.baseUrl}${path}`, { method });
        assert.equal(res.status, 401, `${method} ${path}`);
      }
    }
  });

  it('keeps users out of provider/admin pages and providers out of other providers (403)', async () => {
    const userCookie = cookieFrom(await login({ email: 'giannis.k@gmail.com', password: TEST_PASSWORD }));
    const providerCookie = cookieFrom(await login({ username: 'dimos_thessalonikis', password: TEST_PASSWORD }));
    assert.equal((await api('/providers/5', { cookie: userCookie })).status, 403);
    assert.equal((await api('/admin', { cookie: userCookie })).status, 403);
    assert.equal((await api('/admin', { cookie: providerCookie })).status, 403);
    assert.equal((await api('/providers/6', { cookie: providerCookie })).status, 403);
  });
});

describe('POST /logout', () => {
  it('ends the session: the cookie is cleared and the old session no longer works', async () => {
    const loggedIn = await login({ email: 'giannis.k@gmail.com', password: TEST_PASSWORD });
    const cookie = cookieFrom(loggedIn);
    assert.equal((await api('/users/giannis_k', { cookie })).status, 200);

    const res = await api('/logout', { method: 'POST', cookie });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { success: true, data: null, error: null, message: 'Logged out.' });
    assert.match(res.headers.get('set-cookie') ?? '', /better-auth\.session_token=;.*Max-Age=0/i);
    assert.equal(res.headers.get('cache-control'), 'no-store');

    assert.equal((await api('/users/giannis_k', { cookie })).status, 401, 'old session is revoked server-side');
  });

  it('is idempotent: 200 without a session', async () => {
    const res = await api('/logout', { method: 'POST' });
    assert.equal(res.status, 200);
  });

  it('only accepts POST (no logout via a GET link)', async () => {
    assert.equal((await api('/logout')).status, 405);
  });
});

describe('/users/:username is closed to the public', () => {
  const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
  let owner;
  let otherUser;
  let admin;

  before(async () => {
    owner = await sessionCookieForMockUser(2); // giannis_k
    otherUser = await sessionCookieForMockUser(3); // eleni_p
    admin = await sessionCookieForMockUser(1);
  });

  for (const method of METHODS) {
    it(`${method} without a session -> 401`, async () => {
      const res = await fetch(`${server.baseUrl}/users/giannis_k`, { method });
      assert.equal(res.status, 401);
    });
  }

  it('rejects forged or empty session cookies for every method (401)', async () => {
    for (const method of METHODS) {
      for (const cookie of ['better-auth.session_token=forged.signature', 'better-auth.session_token=']) {
        const res = await fetch(`${server.baseUrl}/users/giannis_k`, { method, headers: { Cookie: cookie } });
        assert.equal(res.status, 401, `${method} with ${cookie}`);
      }
    }
  });

  it("forbids a logged-in user from opening another user's page (403)", async () => {
    const res = await api('/users/giannis_k', { cookie: otherUser });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error, 'FORBIDDEN');
  });

  it('lets the owner open the page (GET and HEAD), case-insensitively', async () => {
    assert.equal((await api('/users/giannis_k', { cookie: owner })).status, 200);
    assert.equal((await api('/users/Giannis_K', { cookie: owner })).status, 200);
    assert.equal((await fetch(`${server.baseUrl}/users/giannis_k`, { method: 'HEAD', headers: { Cookie: owner } })).status, 200);
  });

  it('routes account PUT/DELETE to the owner (400 without a body here) and answers 403 for others', async () => {
    // Full behaviour of these endpoints: tests/accountSettings.test.js.
    for (const method of ['PUT', 'DELETE']) {
      const own = await fetch(`${server.baseUrl}/users/giannis_k`, { method, headers: { Cookie: owner } });
      assert.equal(own.status, 400, method);
      assert.equal((await own.json()).error, 'VALIDATION_ERROR');
      const other = await fetch(`${server.baseUrl}/users/giannis_k`, { method, headers: { Cookie: otherUser } });
      assert.equal(other.status, 403, method);
    }
  });

  it('answers unsupported methods from the owner with 405 and an Allow header', async () => {
    for (const method of ['POST', 'PATCH']) {
      const res = await fetch(`${server.baseUrl}/users/giannis_k`, { method, headers: { Cookie: owner } });
      assert.equal(res.status, 405, method);
      assert.equal(res.headers.get('allow'), 'GET, HEAD, PUT, DELETE');
    }
  });

  it('lets an admin open any user page, and returns 404 for unknown users', async () => {
    assert.equal((await api('/users/giannis_k', { cookie: admin })).status, 200);
    assert.equal((await api('/users/no_such_user', { cookie: admin })).status, 404);
  });

  it('locks the page as soon as the account is banned, even with a live session', async () => {
    const cookie = await sessionCookieForMockUser(4); // kostas_d
    assert.equal((await api('/users/kostas_d', { cookie })).status, 200);
    authDb.user.find((u) => u.id === '4').isBanned = true;
    const res = await api('/users/kostas_d', { cookie });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error, 'ACCOUNT_BANNED');
  });

  it('answers CORS preflights for the trusted frontend origin (credentials allowed)', async () => {
    const res = await fetch(`${server.baseUrl}/events`, {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'GET' },
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    assert.equal(res.headers.get('access-control-allow-credentials'), 'true');
  });
});
