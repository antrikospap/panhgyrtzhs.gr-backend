/**
 * Tests for the sliding session: requireAuth and optionalAuth forward the cookies Better Auth sets
 * while reading the session, so an active user's session cookie is extended in the browser too
 * (not only on the server), and a stale cookie is cleared.
 * Run with: npm test
 */
import { authDb, sessionCookieForMockUser, startServer, apiClient } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Better Auth's default session lifetime (7 days), in seconds. */
const SESSION_MAX_AGE = 7 * 24 * 60 * 60;

let server;
let api;

/** The latest session row of a user. */
const latestSession = (userId) => authDb.session.filter((s) => s.userId === String(userId)).at(-1);

/** Logs mock user 2 in and makes the session look `ageDays` old (it then expires in 7 - ageDays days). */
async function sessionAged(ageDays) {
  const cookie = await sessionCookieForMockUser(2);
  latestSession(2).expiresAt = new Date(Date.now() + (7 - ageDays) * DAY_MS);
  return cookie;
}

/** The session_token Set-Cookie header of a response, if any. */
const sessionSetCookie = (res) => res.headers.getSetCookie().find((c) => c.includes('session_token='));

before(async () => {
  server = await startServer();
  api = apiClient(server.baseUrl);
});

after(() => server.close());

describe('session refresh', () => {
  it('protected route: re-issues the cookie of a session older than 1 day and extends it to 7 days', async () => {
    const cookie = await sessionAged(2);
    const res = await api('/users/giannis_k', { cookie });

    assert.equal(res.status, 200);
    const refreshed = sessionSetCookie(res);
    assert.ok(refreshed, 'the refreshed session cookie is sent to the browser');
    assert.match(refreshed, new RegExp(`Max-Age=${SESSION_MAX_AGE}`));
    assert.match(refreshed, /HttpOnly/i);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.ok(latestSession(2).expiresAt.getTime() > Date.now() + 6.9 * DAY_MS, 'server-side expiry extended');

    const again = await api('/users/giannis_k', { cookie: refreshed.split(';')[0] });
    assert.equal(again.status, 200, 'the re-issued cookie works');
  });

  it('protected route: sends no cookie when the session is less than 1 day old', async () => {
    const cookie = await sessionAged(0);
    const res = await api('/users/giannis_k', { cookie });
    assert.equal(res.status, 200);
    assert.equal(sessionSetCookie(res), undefined);
  });

  it('protected route: clears the cookie of an expired session', async () => {
    const cookie = await sessionCookieForMockUser(2);
    latestSession(2).expiresAt = new Date(Date.now() - 1000);
    const res = await api('/users/giannis_k', { cookie });

    assert.equal(res.status, 401);
    assert.match(sessionSetCookie(res) ?? '', /Max-Age=0/, 'the stale cookie is removed from the browser');
  });

  it('public route with optionalAuth: refreshes the session and marks that response no-store', async () => {
    const cookie = await sessionAged(2);
    const res = await api('/events/101', { cookie });

    assert.equal(res.status, 200);
    assert.ok(sessionSetCookie(res), 'the refreshed session cookie is sent to the browser');
    assert.equal(res.headers.get('cache-control'), 'no-store', 'a response that sets a cookie is never cached');
  });

  it('public route with optionalAuth: guests get no cookie and stay cacheable', async () => {
    const res = await api('/events/101');
    assert.equal(res.status, 200);
    assert.equal(res.headers.getSetCookie().length, 0);
    assert.equal(res.headers.get('cache-control'), null);
  });
});
