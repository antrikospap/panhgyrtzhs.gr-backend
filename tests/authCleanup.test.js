/**
 * Tests for the periodic auth cleanup (purgeExpiredAuthRecords, run by server.js): expired
 * password-reset tokens and expired sessions are deleted; valid ones are kept and keep working.
 * Run with: npm test
 */
import { authDb, sessionCookieForMockUser, startServer, apiClient } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { purgeExpiredAuthRecords } = await import('../services/authService.js');
const { getDevOutbox } = await import('../services/emailService.js');

let server;
let api;

const past = () => new Date(Date.now() - 60_000);

/** Requests a password reset for `email` and returns the token from the emailed link. */
async function resetToken(email) {
  assert.equal((await api('/password-reset', { method: 'POST', body: { email } })).status, 200);
  await new Promise((resolve) => setTimeout(resolve, 50)); // the email is sent without being awaited
  const mail = getDevOutbox().filter((m) => m.to === email && m.subject.startsWith('Reset')).at(-1);
  return new URL(mail.text.match(/https?:\/\/\S+/)[0]).searchParams.get('token');
}

const verificationRow = (token) => authDb.verification.find((v) => v.identifier === `reset-password:${token}`);

before(async () => {
  server = await startServer();
  api = apiClient(server.baseUrl);
});

after(() => server.close());

describe('purgeExpiredAuthRecords', () => {
  it('deletes expired password-reset tokens and keeps valid ones', async () => {
    const expiredToken = await resetToken('giannis.k@gmail.com');
    const validToken = await resetToken('eleni.p@gmail.com');
    verificationRow(expiredToken).expiresAt = past();

    const result = await purgeExpiredAuthRecords();

    assert.ok(result.verifications >= 1);
    assert.equal(verificationRow(expiredToken), undefined, 'expired token deleted');
    assert.ok(verificationRow(validToken), 'valid token kept');
    assert.equal((await api(`/password-reset?token=${validToken}`)).status, 200, 'and still works');
    assert.equal((await api(`/password-reset?token=${expiredToken}`)).status, 400);
  });

  it('deletes expired sessions and keeps valid ones logged in', async () => {
    const expiredCookie = await sessionCookieForMockUser(4);
    const expiredSession = authDb.session.filter((s) => s.userId === '4').at(-1);
    expiredSession.expiresAt = past();
    const validCookie = await sessionCookieForMockUser(2);
    const validSession = authDb.session.filter((s) => s.userId === '2').at(-1);

    const result = await purgeExpiredAuthRecords();

    assert.ok(result.sessions >= 1);
    assert.equal(authDb.session.some((s) => s.id === expiredSession.id), false, 'expired session deleted');
    assert.ok(authDb.session.some((s) => s.id === validSession.id), 'valid session kept');
    assert.equal((await api('/users/giannis_k', { cookie: validCookie })).status, 200);
    assert.equal((await api('/users/kostas_d', { cookie: expiredCookie })).status, 401);
  });

  it('does nothing when nothing has expired', async () => {
    await purgeExpiredAuthRecords();
    assert.deepEqual(await purgeExpiredAuthRecords(), { verifications: 0, sessions: 0 });
  });
});
