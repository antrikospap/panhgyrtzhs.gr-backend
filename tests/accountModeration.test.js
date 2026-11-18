/**
 * Tests for M5: the Better Auth store is the single source of truth for ban status;
 * setUserBanStatus updates it, mirrors it into data/users.js and revokes sessions.
 * Run with: npm test
 */
import { authDb, sessionCookieForMockUser, setMockUserPassword, startServer, apiClient, TEST_PASSWORD } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { users } = await import('../data/users.js');
const { setUserBanStatus } = await import('../services/accountModerationService.js');
const { getDeletionRequest } = await import('../services/eventDeletionService.js');

const ADMIN = { id: 1, role: 'ADMIN' };
const authUser = (id) => authDb.user.find((u) => u.id === String(id));
const profile = (id) => users.find((u) => u.id === id);
const sessionsOf = (id) => authDb.session.filter((s) => s.userId === String(id)).length;

let server;
let api;

const login = (email) =>
  fetch(`${server.baseUrl}/login`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: TEST_PASSWORD }),
  });

before(async () => {
  server = await startServer();
  api = apiClient(server.baseUrl);
});

after(() => server.close());

describe('setUserBanStatus', () => {
  it('bans: updates the auth store AND the users.js mirror, revokes every session, blocks login', async () => {
    // Two live sessions for kostas_d (id 4).
    const cookieA = await sessionCookieForMockUser(4);
    const cookieB = await sessionCookieForMockUser(4);
    assert.equal(sessionsOf(4), 2);
    assert.equal((await api('/users/kostas_d', { cookie: cookieA })).status, 200);

    const result = await setUserBanStatus(4, true, ADMIN);
    assert.deepEqual(result, { id: 4, username: 'kostas_d', isBanned: true, sessionsRevoked: true, changed: true });

    assert.equal(authUser(4).isBanned, true, 'source of truth updated');
    assert.equal(profile(4).isBanned, true, 'users.js mirror updated by the hook');
    assert.equal(sessionsOf(4), 0, 'all sessions revoked');
    assert.equal((await api('/users/kostas_d', { cookie: cookieA })).status, 401);
    assert.equal((await api('/users/kostas_d', { cookie: cookieB })).status, 401);
    assert.equal((await login('kostas.d@gmail.com')).status, 401, 'cannot log in while banned');
  });

  it('unbans: both stores updated, the user can log in again', async () => {
    const result = await setUserBanStatus(4, false, ADMIN);
    assert.equal(result.isBanned, false);
    assert.equal(result.sessionsRevoked, false);
    assert.equal(authUser(4).isBanned, false);
    assert.equal(profile(4).isBanned, false);
    assert.equal((await login('kostas.d@gmail.com')).status, 303);
  });

  it('keeps the admin review data consistent (provider ban status comes from the mirror)', async () => {
    const before = getDeletionRequest(1).provider.isBanned; // provider 7 owns request 1
    assert.equal(before, false);
    await setUserBanStatus(7, true, ADMIN);
    assert.equal(getDeletionRequest(1).provider.isBanned, true);
    await setUserBanStatus(7, false, ADMIN);
    assert.equal(getDeletionRequest(1).provider.isBanned, false);
  });

  it('mirrors a pre-banned mock user correctly (seed is consistent)', () => {
    assert.equal(authUser(8).isBanned, true);
    assert.equal(profile(8).isBanned, true);
  });

  it('is idempotent', async () => {
    await setUserBanStatus(3, true, ADMIN);
    await setUserBanStatus(3, true, ADMIN);
    assert.equal(authUser(3).isBanned, true);
    await setUserBanStatus(3, false, ADMIN);
    assert.equal(profile(3).isBanned, false);
  });

  it('refuses to let an admin ban their own account (403)', async () => {
    await assert.rejects(setUserBanStatus(1, true, ADMIN), (err) => err.statusCode === 403 && err.code === 'FORBIDDEN');
    assert.equal(authUser(1).isBanned, false);
  });

  it('returns 404 for an unknown account and 400 for a non-boolean status', async () => {
    await assert.rejects(setUserBanStatus(99999, true, ADMIN), (err) => err.statusCode === 404);
    await assert.rejects(setUserBanStatus(2, 'yes', ADMIN), (err) => err.statusCode === 400);
    assert.equal(authUser(2).isBanned, false);
  });

  it('a banned account cannot get a new session through any login method', async () => {
    await setMockUserPassword(2);
    await setUserBanStatus(2, true, ADMIN);
    const byUsername = await fetch(`${server.baseUrl}/login`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'giannis_k', password: TEST_PASSWORD }),
    });
    assert.equal(byUsername.status, 401);
    assert.equal((await login('giannis.k@gmail.com')).status, 401);
    assert.equal(sessionsOf(2), 0);
    await setUserBanStatus(2, false, ADMIN);
  });
});
