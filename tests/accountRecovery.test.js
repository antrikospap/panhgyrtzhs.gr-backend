/**
 * Tests for account pre-hijacking protection (H1):
 *   - signing up again with a registered email (verified OR still pending) never replaces or cancels
 *     the existing account: same response, the owner is emailed a notice (never a verification link);
 *   - password reset by email lets the inbox owner reclaim an account (sessions revoked, email verified);
 *   - unverified accounts are purged after 24 hours.
 * Run with: npm test
 */
import { authDb, openEmailLink, startServer, apiClient } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { getDevOutbox } = await import('../services/emailService.js');
const { users } = await import('../data/users.js');
const { purgeUnverifiedAccounts } = await import('../services/authService.js');

let server;
let api;

const login = (email, password) =>
  fetch(`${server.baseUrl}/login`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
const cookieFrom = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
const mails = (to, subjectStart) => getDevOutbox().filter((m) => m.to === to && m.subject.startsWith(subjectStart));
const linkIn = (mail) => new URL(mail.text.match(/https?:\/\/\S+/)[0]);
const signUp = (username, email, password) => api('/usersignup', { method: 'POST', body: { username, email, password } });

before(async () => {
  server = await startServer();
  api = apiClient(server.baseUrl);
});

after(() => server.close());

/** The parts of a sign-up response that must not depend on whether the email is registered. */
const shape = async (res) => {
  const body = await res.json();
  return { status: res.status, success: body.success, error: body.error, message: body.message, keys: Object.keys(body.data ?? {}).sort() };
};

describe('sign-up with the email of a still-unverified account', () => {
  const OWNER = 'pending.owner@example.gr';

  it("never cancels someone's pending sign-up: the first account and its link keep working", async () => {
    const first = await signUp('real_owner', OWNER, 'Owner-Own-Pass1');
    assert.equal(first.status, 201);
    const ownerLink = linkIn(mails(OWNER, 'Verify').at(-1));
    const before = authDb.user.find((u) => u.email === OWNER);

    const second = await signUp('interloper', OWNER, 'Other-Pass-123');
    assert.deepEqual(await shape(second), await shape(first), 'identical response: nothing reveals the pending account');

    const accounts = authDb.user.filter((u) => u.email === OWNER);
    assert.equal(accounts.length, 1, 'no second account');
    assert.equal(accounts[0].id, before.id, 'the same account, not a replacement');
    assert.equal(accounts[0].username, 'real_owner');
    assert.equal(authDb.user.some((u) => u.username === 'interloper'), false, 'the second username was never taken');
    assert.equal(users.some((u) => u.username === 'interloper'), false);
    assert.equal(mails(OWNER, 'Verify').length, 1, 'no new verification link was sent');

    assert.equal((await openEmailLink(api, ownerLink)).status, 200, "the owner's verification link still works");
    assert.equal((await login(OWNER, 'Owner-Own-Pass1')).status, 303);
    assert.equal((await login(OWNER, 'Other-Pass-123')).status, 401);
  });

  it('emails the owner a pending-sign-up notice that carries no link', async () => {
    const email = 'notice.owner@example.gr';
    await signUp('notice_owner', email, 'Owner-Own-Pass2');
    await signUp('notice_other', email, 'Other-Pass-456');
    await new Promise((resolve) => setTimeout(resolve, 50)); // the notice is sent without being awaited

    const notice = mails(email, 'Pending sign-up').at(-1);
    assert.ok(notice, 'the owner is told');
    assert.doesNotMatch(notice.text, /https?:\/\//, 'never a verification link (it would activate the pending account)');
    assert.match(notice.text, /Forgot password/);
    assert.equal(mails(email, 'Sign-up attempt').length, 0, 'the verified-account notice is not used');
  });

  it("lets the inbox owner claim an address someone else pre-registered, by password reset", async () => {
    const VICTIM = 'victim.one@example.gr';
    assert.equal((await signUp('fake_victim', VICTIM, 'Attacker-Knows-1')).status, 201);
    assert.equal((await signUp('real_victim', VICTIM, 'Victim-Own-Pass1')).status, 201);
    assert.equal(authDb.user.find((u) => u.email === VICTIM).username, 'fake_victim', 'nothing was replaced');

    await api('/password-reset', { method: 'POST', body: { email: VICTIM } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const token = linkIn(mails(VICTIM, 'Reset').at(-1)).searchParams.get('token');
    assert.equal((await api('/password-reset/confirm', { method: 'POST', body: { token, newPassword: 'Victim-Own-Pass1' } })).status, 200);

    assert.equal(authDb.user.find((u) => u.email === VICTIM).emailVerified, true, 'the reset verified the address');
    assert.equal((await login(VICTIM, 'Victim-Own-Pass1')).status, 303, 'the owner logs in with their own password');
    assert.equal((await login(VICTIM, 'Attacker-Knows-1')).status, 401, "the pre-registered password is useless");
  });

  it('never replaces a VERIFIED account either (same response, the verified-account notice)', async () => {
    const before = authDb.user.find((u) => u.email === OWNER);
    assert.equal(before.emailVerified, true);
    const res = await signUp('someone_else', OWNER, 'Another-Pass-1');
    assert.equal(res.status, 201);
    const after = authDb.user.find((u) => u.email === OWNER);
    assert.equal(after.id, before.id);
    assert.equal(after.username, 'real_owner');
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(mails(OWNER, 'Sign-up attempt').length >= 1);
  });
});

describe('password reset', () => {
  const OWNER = 'victim.two@example.gr';
  let attackerCookie;

  before(async () => {
    // Worst case: the owner clicked the attacker's link, so the attacker's account is verified and logged in.
    await signUp('victim_two', OWNER, 'Attacker-Knows-2');
    await openEmailLink(api, linkIn(mails(OWNER, 'Verify').at(-1)));
    attackerCookie = cookieFrom(await login(OWNER, 'Attacker-Knows-2'));
    assert.equal((await api('/users/victim_two', { cookie: attackerCookie })).status, 200);
  });

  it('answers every request the same way and only emails existing accounts', async () => {
    const expected = {
      success: true,
      error: null,
      message: 'If an account with this email exists, a password reset link has been sent.',
    };
    for (const email of [OWNER, 'nobody.here@example.gr']) {
      const res = await api('/password-reset', { method: 'POST', body: { email } });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.deepEqual({ success: body.success, error: body.error, message: body.message }, expected);
    }
    assert.equal(mails(OWNER, 'Reset').length, 1);
    assert.equal(mails('nobody.here@example.gr', 'Reset').length, 0);
  });

  it('emails a link to the frontend /reset-password page, whose check (GET /password-reset) validates the token', async () => {
    const link = linkIn(mails(OWNER, 'Reset').at(-1));
    assert.equal(link.pathname, '/reset-password');
    const res = await openEmailLink(api, link);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).data.tokenValid, true);
    assert.equal((await api('/password-reset?token=forged-token')).status, 400);
  });

  it('resets the password, logs out every session and is single-use', async () => {
    const token = linkIn(mails(OWNER, 'Reset').at(-1)).searchParams.get('token');
    const res = await api('/password-reset/confirm', { method: 'POST', body: { token, newPassword: 'Owner-New-Pass1' } });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).data.passwordReset, true);

    assert.equal((await api('/users/victim_two', { cookie: attackerCookie })).status, 401, 'attacker session revoked');
    assert.equal((await login(OWNER, 'Attacker-Knows-2')).status, 401, 'old password no longer works');
    assert.equal((await login(OWNER, 'Owner-New-Pass1')).status, 303);

    const reuse = await api('/password-reset/confirm', { method: 'POST', body: { token, newPassword: 'Another-Pass-2' } });
    assert.equal(reuse.status, 400);
    assert.equal((await reuse.json()).error, 'INVALID_TOKEN');
    assert.equal((await api(`/password-reset?token=${token}`)).status, 400, 'used token is no longer valid');
  });

  it('verifies the email of an unverified account (reset proves inbox control)', async () => {
    const email = 'never.verified@example.gr';
    await signUp('never_verified', email, 'Someone-Else-1');
    assert.equal((await login(email, 'Someone-Else-1')).status, 401);

    await api('/password-reset', { method: 'POST', body: { email } });
    const token = linkIn(mails(email, 'Reset').at(-1)).searchParams.get('token');
    assert.equal((await api('/password-reset/confirm', { method: 'POST', body: { token, newPassword: 'Owner-Pass-123' } })).status, 200);

    assert.equal(authDb.user.find((u) => u.email === email).emailVerified, true);
    assert.equal((await login(email, 'Owner-Pass-123')).status, 303);
  });

  it('validates input (400) and is rate limited', async () => {
    for (const [path, body] of [
      ['/password-reset', {}],
      ['/password-reset', { email: 'not-an-email' }],
      ['/password-reset/confirm', { newPassword: 'Long-Enough-1' }],
      ['/password-reset/confirm', { token: 'abc', newPassword: 'short' }],
    ]) {
      const res = await api(path, { method: 'POST', body });
      assert.equal(res.status, 400, `${path} ${JSON.stringify(body)}`);
      assert.equal((await res.json()).error, 'VALIDATION_ERROR');
    }
    const res = await api('/password-reset', { method: 'POST', body: {} });
    assert.match(res.headers.get('ratelimit-policy') ?? '', /q=1000/);
  });
});

describe('purgeUnverifiedAccounts', () => {
  it('deletes unverified accounts older than 24h and nothing else', async () => {
    await signUp('stale_pending', 'stale.pending@example.gr', 'Festival2026!');
    const verifiedBefore = authDb.user.filter((u) => u.emailVerified).length;

    assert.equal(await purgeUnverifiedAccounts(), 0, 'nothing is older than 24h yet');
    assert.ok(authDb.user.some((u) => u.username === 'stale_pending'));

    const deleted = await purgeUnverifiedAccounts({ now: new Date(Date.now() + 25 * 60 * 60 * 1000) });
    assert.ok(deleted >= 1);
    assert.equal(authDb.user.some((u) => u.username === 'stale_pending'), false);
    assert.equal(users.some((u) => u.username === 'stale_pending'), false, 'profile removed too');
    assert.equal(authDb.account.some((a) => !authDb.user.some((u) => u.id === a.userId)), false, 'no orphan accounts');
    assert.equal(authDb.user.filter((u) => u.emailVerified).length, verifiedBefore, 'verified accounts untouched');
  });

  it('frees the email and username for a new sign-up', async () => {
    assert.equal((await signUp('stale_pending', 'stale.pending@example.gr', 'Festival2026!')).status, 201);
    assert.ok(authDb.user.some((u) => u.username === 'stale_pending'));
  });
});
