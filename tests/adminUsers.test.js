/**
 * Integration tests for admin user management:
 *   - GET /users              list every account, with filters
 *   - PUT /users/{userid}/status  ban / unban (sessions revoked, email notices, admins protected)
 * Run with: npm test
 */
import { authDb, sessionCookieForMockUser, setMockUserPassword, startServer, apiClient, TEST_PASSWORD } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { getDevOutbox } = await import('../services/emailService.js');
const { users } = await import('../data/users.js');

let server;
let api;
let admin;
let user;

const mails = (to, subjectStart) => getDevOutbox().filter((m) => m.to === to && m.subject.startsWith(subjectStart));
const setStatus = (id, body, cookie = admin) => api(`/users/${id}/status`, { method: 'PUT', cookie, body });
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
  admin = await sessionCookieForMockUser(1);
  user = await sessionCookieForMockUser(2);
});

after(() => server.close());

describe('GET /users', () => {
  it('lists every account from the auth store, sorted by id, without credentials', async () => {
    const res = await api('/users', { cookie: admin });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const { data } = await res.json();
    assert.equal(data.length, authDb.user.length);
    assert.deepEqual(data.map((u) => u.id), [...data.map((u) => u.id)].sort((a, b) => a - b));
    assert.deepEqual(Object.keys(data[0]).sort(), ['createdAt', 'email', 'emailVerified', 'id', 'isBanned', 'role', 'username']);
    assert.doesNotMatch(JSON.stringify(data), /password|\$argon2/i);
  });

  it('filters by role, ban status and search (combined)', async () => {
    const providers = (await (await api('/users?role=PROVIDER', { cookie: admin })).json()).data;
    assert.ok(providers.length > 0);
    assert.ok(providers.every((u) => u.role === 'PROVIDER'));

    const banned = (await (await api('/users?isBanned=true', { cookie: admin })).json()).data;
    assert.ok(banned.some((u) => u.username === 'nikos_b'));
    assert.ok(banned.every((u) => u.isBanned));

    const found = (await (await api('/users?search=GMAIL.COM&role=USER&isBanned=false', { cookie: admin })).json()).data;
    assert.ok(found.length > 0);
    assert.ok(found.every((u) => u.email.includes('gmail.com') && u.role === 'USER' && !u.isBanned));
  });

  it('refuses invalid or unknown filters (400) instead of ignoring them', async () => {
    for (const query of ['role=GUEST', 'isBanned=yes', 'role=USER&role=ADMIN', 'sort=email']) {
      const res = await api(`/users?${query}`, { cookie: admin });
      assert.equal(res.status, 400, query);
      assert.equal((await res.json()).error, 'VALIDATION_ERROR');
    }
  });

  it('is for admins only (401 guest, 403 others, 405 other methods)', async () => {
    assert.equal((await api('/users')).status, 401);
    assert.equal((await api('/users', { cookie: user })).status, 403);
    assert.equal((await api('/users', { method: 'POST', cookie: admin })).status, 405);
  });
});

describe('PUT /users/{userid}/status', () => {
  it('bans: logs the user out everywhere, blocks login, mirrors users.js and emails the user', async () => {
    const email = await setMockUserPassword(4);
    const victim = await sessionCookieForMockUser(4);

    const res = await setStatus(4, { isBanned: true });
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).data, { id: 4, username: 'kostas_d', isBanned: true, sessionsRevoked: true, changed: true });

    assert.equal((await api('/users/kostas_d', { cookie: victim })).status, 401, 'logged out');
    assert.equal((await login(email)).status, 401, 'cannot log in');
    assert.equal(users.find((u) => u.id === 4).isBanned, true, 'users.js mirrored');
    assert.equal(mails(email, 'Your account was suspended').length, 1);
  });

  it('unbans: the user can log in again and is emailed', async () => {
    const email = await setMockUserPassword(4);
    const res = await setStatus(4, { isBanned: false });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).data.changed, true);
    assert.equal((await login(email)).status, 303);
    assert.equal(mails(email, 'Your account is active again').length, 1);
  });

  it('changes nothing and sends no email when the status is already set', async () => {
    const before = getDevOutbox().length;
    const res = await setStatus(4, { isBanned: false });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.changed, false);
    assert.equal(body.data.sessionsRevoked, false);
    assert.equal(getDevOutbox().length, before);
  });

  it('never bans an admin: not yourself, not another admin', async () => {
    const self = await setStatus(1, { isBanned: true });
    assert.equal(self.status, 403);
    assert.equal((await self.json()).error, 'FORBIDDEN');

    authDb.user.push({
      id: '9001', name: 'second_admin', email: 'second.admin@panhgyrtzhs.gr', emailVerified: true, image: null,
      username: 'second_admin', displayUsername: 'second_admin', role: 'ADMIN', isBanned: false, createdAt: new Date(), updatedAt: new Date(),
    });
    const other = await setStatus(9001, { isBanned: true });
    assert.equal(other.status, 403);
    assert.equal((await other.json()).error, 'CANNOT_BAN_ADMIN');
    assert.equal(authDb.user.find((u) => u.id === '9001').isBanned, false);
  });

  it('validates the request: unknown account 404, bad body 400, bad id 404/400', async () => {
    assert.equal((await setStatus(99999, { isBanned: true })).status, 404);
    for (const body of [{}, { isBanned: 'true' }, { isBanned: true, role: 'ADMIN' }]) {
      const res = await setStatus(3, body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal((await res.json()).error, 'VALIDATION_ERROR');
    }
    assert.equal((await setStatus('abc', { isBanned: true })).status, 404, 'non-numeric id is not this route');
  });

  it('is for admins only (401 guest, 403 others, 405 other methods)', async () => {
    assert.equal((await api('/users/3/status', { method: 'PUT', body: { isBanned: true } })).status, 401);
    assert.equal((await setStatus(3, { isBanned: true }, user)).status, 403);
    assert.equal(authDb.user.find((u) => u.id === '3').isBanned, false, 'nothing changed');
    assert.equal((await api('/users/3/status', { method: 'GET', cookie: admin })).status, 405);
  });
});
