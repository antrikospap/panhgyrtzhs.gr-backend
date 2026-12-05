/**
 * Tests for authentication/authorization (middleware/auth.js) and the
 * Better Auth secret check (config/auth.js).
 * Run with: npm test
 */
import { authDb, sessionCookieFor, startServer, apiClient } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const { events } = await import('../data/events.js');

let server;
let request;
let adminCookie;
let userCookie;
let providerCookie;
let bannedAdminCookie;

before(async () => {
  server = await startServer();
  request = apiClient(server.baseUrl);

  adminCookie = await sessionCookieFor({ id: '9001', role: 'ADMIN' });
  userCookie = await sessionCookieFor({ id: '9002', role: 'USER' });
  providerCookie = await sessionCookieFor({ id: '9003', role: 'PROVIDER' });
  bannedAdminCookie = await sessionCookieFor({ id: '9004', role: 'ADMIN' });
  authDb.user.find((u) => u.id === '9004').isBanned = true; // banned after logging in
});

after(() => server.close());

describe('GET /events/pending (ADMIN only)', () => {
  it('returns 401 UNAUTHORIZED without a session', async () => {
    const res = await request('/events/pending');
    const body = await res.json();
    assert.equal(res.status, 401);
    assert.deepEqual(body, { success: false, data: null, error: 'UNAUTHORIZED', message: 'Authentication required.' });
  });

  it('returns 401 for a forged or garbage session cookie', async () => {
    for (const cookie of ['better-auth.session_token=forged.value', 'better-auth.session_token=']) {
      const res = await request('/events/pending', { cookie });
      assert.equal(res.status, 401);
    }
  });

  it('returns 403 FORBIDDEN for USER and PROVIDER roles', async () => {
    for (const cookie of [userCookie, providerCookie]) {
      const res = await request('/events/pending', { cookie });
      assert.equal(res.status, 403);
      assert.equal((await res.json()).error, 'FORBIDDEN');
    }
  });

  it('returns 403 ACCOUNT_BANNED for a banned admin, even with a valid session', async () => {
    const res = await request('/events/pending', { cookie: bannedAdminCookie });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error, 'ACCOUNT_BANNED');
  });

  it('returns the pending events for an ADMIN', async () => {
    const res = await request('/events/pending', { cookie: adminCookie });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.ok(body.data.length > 0);
    assert.ok(body.data.every((e) => e.status === 'PENDING'));
  });
});

describe('PUT /events/:eventid/status (ADMIN only)', () => {
  const pendingEvent = () => events.find((e) => e.eventID === 107);

  it('does not change the event without a session (401)', async () => {
    const res = await request('/events/107/status', { method: 'PUT', body: { status: 'APPROVED' } });
    assert.equal(res.status, 401);
    assert.equal(pendingEvent().status, 'PENDING');
  });

  it('does not change the event for a USER (403)', async () => {
    const res = await request('/events/107/status', { method: 'PUT', body: { status: 'APPROVED' }, cookie: userCookie });
    assert.equal(res.status, 403);
    assert.equal(pendingEvent().status, 'PENDING');
  });

  it('checks authorization before validating the body (no information for unauthorized callers)', async () => {
    const res = await request('/events/107/status', { method: 'PUT', body: { status: 'NOT_A_STATUS' } });
    assert.equal(res.status, 401);
  });

  it('lets an ADMIN approve the event', async () => {
    const res = await request('/events/107/status', { method: 'PUT', body: { status: 'APPROVED' }, cookie: adminCookie });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).data.status, 'APPROVED');
    assert.equal(pendingEvent().status, 'APPROVED');
  });
});

describe('public routes stay public', () => {
  it('GET /best-events works without a session', async () => {
    assert.equal((await request('/best-events')).status, 200);
  });
});

describe('BETTER_AUTH_SECRET check (config/auth.js)', () => {
  const configUrl = new URL('../config/auth.js', import.meta.url).href;
  const projectRoot = fileURLToPath(new URL('..', import.meta.url));

  /** Imports config/auth.js in a fresh Node process with the given environment overrides. */
  function loadConfigWith(env) {
    // No inherited TRUSTED_ORIGINS: the test helper's http:// origin is (rightly) refused in production.
    // FRONTEND_URL is required outside tests; an https:// one is valid in every environment.
    const childEnv = { ...process.env, TRUSTED_ORIGINS: '', FRONTEND_URL: 'https://panhgyrtzhs.gr', ...env };
    for (const [key, value] of Object.entries(env)) if (value === undefined) delete childEnv[key];
    return spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(configUrl)});`], {
      cwd: projectRoot,
      env: childEnv,
      encoding: 'utf-8',
    });
  }

  const cases = [
    ['missing, NODE_ENV unset', { NODE_ENV: undefined, BETTER_AUTH_SECRET: undefined }, /BETTER_AUTH_SECRET is not set/],
    ['missing, development', { NODE_ENV: 'development', BETTER_AUTH_SECRET: undefined }, /BETTER_AUTH_SECRET is not set/],
    ['missing, production', { NODE_ENV: 'production', BETTER_AUTH_SECRET: undefined }, /BETTER_AUTH_SECRET is not set/],
    ['too short', { NODE_ENV: 'development', BETTER_AUTH_SECRET: 'short-secret' }, /too weak/],
    ["Better Auth's public default", { NODE_ENV: 'development', BETTER_AUTH_SECRET: 'better-auth-secret-12345678901234567890' }, /too weak/],
  ];

  for (const [label, env, expected] of cases) {
    it(`refuses to start when the secret is ${label}`, () => {
      const result = loadConfigWith(env);
      assert.notEqual(result.status, 0, 'process exited with an error');
      assert.match(result.stderr, expected);
    });
  }

  it('starts with a strong secret outside tests', () => {
    const result = loadConfigWith({ NODE_ENV: 'development', BETTER_AUTH_SECRET: randomBytes(32).toString('base64') });
    assert.equal(result.status, 0, result.stderr);
  });
});
