/**
 * Tests for the auth rate limiters (middleware/security.js): every auth action has its own counter,
 * failed logins are limited per IP and per account, email-sending routes per IP and per target
 * address, and logout is never auth-limited.
 * The limits are set very low here, before the app loads. Tests in this file share the counters
 * (one client IP), so they run in order and each one accounts for what the previous ones used.
 * Run with: npm test
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.LOGIN_RATE_LIMIT_MAX = '6';
process.env.LOGIN_ACCOUNT_RATE_LIMIT_MAX = '2';
process.env.SIGNUP_RATE_LIMIT_MAX = '2';
process.env.EMAIL_RATE_LIMIT_MAX = '5';
process.env.EMAIL_RECIPIENT_RATE_LIMIT_MAX = '2';
process.env.TOKEN_RATE_LIMIT_MAX = '3';
process.env.ACCOUNT_PASSWORD_RATE_LIMIT_MAX = '2';
process.env.EMAIL_CHANGE_RATE_LIMIT_MAX = '1';

const { startServer, setMockUserPassword, sessionCookieForMockUser, TEST_PASSWORD } = await import('./helpers.js');

let server;
let userEmail;
let otherEmail;

/** POST/GET with a JSON body, without following redirects. */
const call = (path, { method = 'POST', body, cookie } = {}) =>
  fetch(`${server.baseUrl}${path}`, {
    method,
    redirect: 'manual',
    headers: { ...(body && { 'Content-Type': 'application/json' }), ...(cookie && { Cookie: cookie }) },
    body: body && JSON.stringify(body),
  });

const login = (email, password) => call('/login', { body: { email, password } });

/** Asserts a standard 429 response with the given message. */
async function assertLimited(res, message) {
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { success: false, data: null, error: 'TOO_MANY_REQUESTS', message });
}

before(async () => {
  server = await startServer();
  userEmail = await setMockUserPassword(2);
  otherEmail = await setMockUserPassword(3);
});

after(() => server.close());

describe('auth rate limits', () => {
  it('keeps a separate counter per action: using up sign-up blocks neither login, logout nor links', async () => {
    for (let i = 0; i < 2; i++) {
      const res = await call('/usersignup', {
        body: { username: `limit_user${i}`, email: `limit${i}@example.gr`, password: 'Str0ng-Passw0rd!' },
      });
      assert.equal(res.status, 201);
    }
    await assertLimited(
      await call('/usersignup', { body: { username: 'limit_user9', email: 'limit9@example.gr', password: 'Str0ng-Passw0rd!' } }),
      'Too many sign-up attempts, please try again later.',
    );

    assert.equal((await login(userEmail, TEST_PASSWORD)).status, 303, 'login still works');
    assert.equal((await call('/usersignup/verify', { body: { token: 'bad' } })).status, 400, 'links still work');
  });

  it('never limits logout with the auth limits', async () => {
    for (let i = 0; i < 10; i++) {
      assert.equal((await call('/logout')).status, 200);
    }
  });

  it('does not count successful logins', async () => {
    for (let i = 0; i < 8; i++) {
      assert.equal((await login(userEmail, TEST_PASSWORD)).status, 303, `successful login ${i + 1}`);
    }
  });

  it('locks one account after repeated failures (even the right password), without blocking other accounts', async () => {
    assert.equal((await login(userEmail, 'wrong-password-1')).status, 401);
    assert.equal((await login(` ${userEmail.toUpperCase()} `, 'wrong-password-2')).status, 401, 'same account, other spelling');
    await assertLimited(await login(userEmail, 'wrong-password-3'), 'Too many failed login attempts, please try again later.');
    assert.equal((await login(userEmail, TEST_PASSWORD)).status, 429, 'locked for the rest of the window');

    assert.equal((await login(otherEmail, 'wrong-password')).status, 401, 'another account is not affected');
  });

  it('limits failed logins per IP across accounts, unknown accounts included', async () => {
    // The IP counter already holds 5 failures (4 for the locked account + 1 for the other account).
    assert.equal((await login(otherEmail, 'wrong-password')).status, 401);
    await assertLimited(await login('nobody@example.gr', 'wrong-password'), 'Too many failed login attempts, please try again later.');
  });

  it('limits emails per target address (shared by both email routes) and per IP', async () => {
    const message = 'Too many email requests, please try again later.';
    assert.equal((await call('/password-reset', { body: { email: 'target@example.gr' } })).status, 200);
    assert.equal((await call('/password-reset', { body: { email: 'Target@Example.gr' } })).status, 200);
    await assertLimited(await call('/password-reset', { body: { email: 'target@example.gr' } }), message);
    await assertLimited(await call('/usersignup/resend-verification', { body: { email: 'target@example.gr' } }), message);

    assert.equal((await call('/password-reset', { body: { email: 'someone-else@example.gr' } })).status, 200);
    await assertLimited(await call('/password-reset', { body: { email: 'third@example.gr' } }), message);
  });

  it('limits link checks and reset confirmations per IP', async () => {
    // One link check was already used by the first test.
    assert.equal((await call('/password-reset?token=bad', { method: 'GET' })).status, 400);
    assert.equal((await call('/password-reset/confirm', { body: { token: 'bad', newPassword: 'Str0ng-Passw0rd!' } })).status, 400);
    await assertLimited(await call('/usersignup/verify', { body: { token: 'bad' } }), 'Too many attempts, please try again later.');
  });

  it('limits failed password checks per logged-in user (account update and deletion share one counter)', async () => {
    const kostas = await sessionCookieForMockUser(4);
    const wrong = { new_password: 'Brand-New-Passw0rd!', current_password: 'wrong-password' };
    assert.equal((await call('/users/kostas_d', { method: 'PUT', cookie: kostas, body: wrong })).status, 403);
    assert.equal((await call('/users/kostas_d', { method: 'DELETE', cookie: kostas, body: { current_password: 'wrong' } })).status, 403);
    await assertLimited(
      await call('/users/kostas_d', { method: 'PUT', cookie: kostas, body: { ...wrong, current_password: TEST_PASSWORD } }),
      'Too many failed attempts, please try again later.',
    );
  });

  it('limits accepted email change requests per logged-in user, not rejected ones', async () => {
    const eleni = await sessionCookieForMockUser(3);
    const change = (body) => call('/users/eleni_p', { method: 'PUT', cookie: eleni, body });
    assert.equal((await change({ new_email: 'eleni.p@gmail.com', current_password: TEST_PASSWORD })).status, 400, 'rejected: not counted');
    assert.equal((await change({ new_email: 'eleni-new@example.gr', current_password: TEST_PASSWORD })).status, 200);
    await assertLimited(
      await change({ new_email: 'eleni-other@example.gr', current_password: TEST_PASSWORD }),
      'Too many email requests, please try again later.',
    );
    for (let i = 0; i < 3; i++) {
      assert.equal((await change({ new_email: 'eleni-more@example.gr', current_password: TEST_PASSWORD })).status, 429);
    }
    assert.equal(
      (await change({ new_username: 'eleni_renamed', current_password: TEST_PASSWORD })).status,
      200,
      'other changes are not limited: the email 429s never count as wrong passwords',
    );
  });
});
