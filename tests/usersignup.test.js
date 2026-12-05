/**
 * Integration tests for user sign-up (POST /usersignup) and email verification (POST /usersignup/verify,
 * sent by the frontend /verify-email page the email links to).
 * Uses Node's built-in test runner and fetch against the real Express app on a random port.
 * Run with: npm test
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

// Configure the environment before the app (and its env-dependent modules) is loaded.
process.env.NODE_ENV = 'test';
process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('base64');
process.env.RATE_LIMIT_MAX = '1000';
process.env.LOGIN_RATE_LIMIT_MAX = '1000';
process.env.LOGIN_ACCOUNT_RATE_LIMIT_MAX = '1000';
process.env.SIGNUP_RATE_LIMIT_MAX = '1000';
process.env.EMAIL_RATE_LIMIT_MAX = '1000';
process.env.EMAIL_RECIPIENT_RATE_LIMIT_MAX = '1000';
process.env.TOKEN_RATE_LIMIT_MAX = '1000';
process.env.ACCOUNT_PASSWORD_RATE_LIMIT_MAX = '1000';
process.env.EMAIL_CHANGE_RATE_LIMIT_MAX = '1000';

const { default: app } = await import('../app.js');
const { authDb } = await import('../data/authStore.js');
const { users } = await import('../data/users.js');
const { getDevOutbox } = await import('../services/emailService.js');

let server;
let baseUrl;

const signUp = (body) =>
  fetch(`${baseUrl}/usersignup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

/**
 * What the frontend /verify-email page does after the user clicks Confirm: POST /usersignup/verify
 * with the token from the link's query string ("?token=..."; an empty query sends no token).
 */
const verify = (query, headers = {}) => {
  const token = new URLSearchParams(query).get('token');
  return fetch(`${baseUrl}/usersignup/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(token === null ? {} : { token }),
  });
};

const resend = (body) =>
  fetch(`${baseUrl}/usersignup/resend-verification`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

/** Number of verification emails sent so far to `email`. */
const verificationMailCount = (email) =>
  getDevOutbox().filter((m) => m.to === email && m.subject.startsWith('Verify')).length;

/** Returns the verification link from the latest email sent to `email`, or undefined. */
function latestVerificationLink(email) {
  const mail = getDevOutbox().filter((m) => m.to === email && m.subject.startsWith('Verify')).at(-1);
  return mail?.text.match(/https?:\/\/\S+/)?.[0];
}

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://localhost:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

describe('seeded auth store', () => {
  it('mirrors every mock user with a verified email and an Argon2id credential', () => {
    assert.equal(authDb.user.length >= 10, true);
    for (const u of users.slice(0, 10)) {
      const authUser = authDb.user.find((a) => a.id === String(u.id));
      assert.ok(authUser, `auth user ${u.id}`);
      assert.equal(authUser.emailVerified, true);
      const account = authDb.account.find((a) => a.userId === String(u.id) && a.providerId === 'credential');
      assert.match(account.password, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    }
  });
});

describe('POST /usersignup', () => {
  const newUser = { username: 'Giorgos_P', email: '  Giorgos.P@Example.GR ', password: 'Festival2026!' };
  const email = 'giorgos.p@example.gr';

  it('creates an unverified USER account and returns 201 without id or token', async () => {
    const res = await signUp(newUser);
    const body = await res.json();

    assert.equal(res.status, 201);
    assert.deepEqual(body, {
      success: true,
      data: { username: 'Giorgos_P', email, emailVerified: false },
      error: null,
      message: 'Sign-up received. Check your email for a link to verify your account.',
    });

    const authUser = authDb.user.find((u) => u.email === email);
    assert.equal(authUser.emailVerified, false);
    assert.equal(authUser.username, 'giorgos_p');
    assert.equal(authUser.role, 'USER');
    assert.equal(authUser.isBanned, false);
  });

  it('stores the password as an Argon2id hash, never in plaintext', () => {
    const authUser = authDb.user.find((u) => u.email === email);
    const account = authDb.account.find((a) => a.userId === authUser.id);
    assert.match(account.password, /^\$argon2id\$/);
    assert.equal(JSON.stringify(authDb).includes(newUser.password), false);
  });

  it('adds a numeric-id profile to the users collection', () => {
    const profile = users.find((u) => u.email === email);
    assert.deepEqual(profile, { id: 11, username: 'giorgos_p', email, role: 'USER', isBanned: false });
  });

  it('emails a verification link to the frontend /verify-email page (never to the API)', () => {
    const link = latestVerificationLink(email);
    assert.ok(link, 'verification email sent');
    const url = new URL(link);
    assert.equal(url.origin, 'http://localhost:5173', 'the frontend (FRONTEND_URL)');
    assert.equal(url.pathname, '/verify-email');
    assert.ok(url.searchParams.get('token'));
  });

  it('answers an already registered email exactly like a new one, without creating an account', async () => {
    const usersBefore = users.length;
    const authUsersBefore = authDb.user.length;

    const res = await signUp({ username: 'someone_new', email: 'Giannis.K@gmail.com', password: 'Festival2026!' });
    const body = await res.json();

    assert.equal(res.status, 201);
    assert.deepEqual(body.data, { username: 'someone_new', email: 'giannis.k@gmail.com', emailVerified: false });
    assert.equal(users.length, usersBefore);
    assert.equal(authDb.user.length, authUsersBefore);
    assert.equal(latestVerificationLink('giannis.k@gmail.com'), undefined);
    assert.ok(getDevOutbox().some((m) => m.to === 'giannis.k@gmail.com' && m.subject.startsWith('Sign-up attempt')));
  });

  it('rejects a username that is already taken (case-insensitive)', async () => {
    const res = await signUp({ username: 'Giannis_K', email: 'other@example.gr', password: 'Festival2026!' });
    const body = await res.json();
    assert.equal(res.status, 400);
    assert.equal(body.success, false);
    assert.equal(body.error, 'USERNAME_IS_ALREADY_TAKEN');
  });

  it('refuses a client-supplied role or any other unknown field (400) and creates nothing', async () => {
    for (const extra of [{ role: 'ADMIN' }, { isBanned: false }, { emailVerified: true }]) {
      const res = await signUp({ username: 'sneaky', email: 'sneaky@example.gr', password: 'Festival2026!', ...extra });
      assert.equal(res.status, 400, JSON.stringify(extra));
      assert.equal((await res.json()).error, 'VALIDATION_ERROR');
    }
    assert.equal(authDb.user.some((u) => u.email === 'sneaky@example.gr'), false);
  });

  const invalidBodies = [
    ['missing username', { email: 'a@example.gr', password: 'Festival2026!' }],
    ['too short username', { username: 'ab', email: 'a@example.gr', password: 'Festival2026!' }],
    ['username with spaces', { username: 'bad name', email: 'a@example.gr', password: 'Festival2026!' }],
    ['invalid email', { username: 'valid_name', email: 'not-an-email', password: 'Festival2026!' }],
    ['short password', { username: 'valid_name', email: 'a@example.gr', password: 'short' }],
    ['non-string password', { username: 'valid_name', email: 'a@example.gr', password: 12345678 }],
  ];
  for (const [label, body] of invalidBodies) {
    it(`returns 400 VALIDATION_ERROR for ${label}`, async () => {
      const res = await signUp(body);
      const json = await res.json();
      assert.equal(res.status, 400);
      assert.equal(json.error, 'VALIDATION_ERROR');
      assert.equal(json.data, null);
    });
  }

  it('returns 400 INVALID_JSON for a malformed body', async () => {
    const res = await signUp('{"username": ');
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'INVALID_JSON');
  });

  it('is protected by the auth rate limiter', async () => {
    const res = await signUp({});
    assert.match(res.headers.get('ratelimit-policy') ?? '', /q=1000/);
  });
});

describe('POST /usersignup/verify (email verification)', () => {
  const email = 'giorgos.p@example.gr';

  it('verifies the email from the link and returns 200', async () => {
    const link = new URL(latestVerificationLink(email));
    const res = await verify(link.search);
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.deepEqual(body, {
      success: true,
      data: { emailVerified: true },
      error: null,
      message: 'Email verified. You can now log in.',
    });
    assert.equal(authDb.user.find((u) => u.email === email).emailVerified, true);
  });

  it('does not sign the user in (no session is created)', () => {
    const authUser = authDb.user.find((u) => u.email === email);
    assert.equal(authDb.session.some((s) => s.userId === authUser.id), false);
  });

  it('is idempotent for an already verified email', async () => {
    const link = new URL(latestVerificationLink(email));
    const res = await verify(link.search);
    assert.equal(res.status, 200);
  });

  it('returns 400 INVALID_TOKEN for a forged token', async () => {
    const res = await verify('?token=not-a-real-token');
    const body = await res.json();
    assert.equal(res.status, 400);
    assert.equal(body.error, 'INVALID_TOKEN');
  });

  it('returns 400 VALIDATION_ERROR when the token is missing', async () => {
    const res = await verify('');
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'VALIDATION_ERROR');
  });

  it('never verifies through a GET: the old link URLs answer 405 and change nothing', async () => {
    const email2 = 'get-link@example.gr';
    assert.equal((await signUp({ username: 'get_link', email: email2, password: 'Festival2026!' })).status, 201);
    const token = new URL(latestVerificationLink(email2)).searchParams.get('token');

    for (const path of [`/usersignup?token=${encodeURIComponent(token)}`, `/usersignup/verify?token=${encodeURIComponent(token)}`]) {
      const res = await fetch(`${baseUrl}${path}`);
      assert.equal(res.status, 405, path);
      assert.equal(res.headers.get('allow'), 'POST');
    }
    assert.equal(authDb.user.find((u) => u.email === email2).emailVerified, false, 'still unverified');
  });

  it('refuses the confirmation from another website (403 INVALID_ORIGIN, CSRF)', async () => {
    const email3 = 'csrf-link@example.gr';
    assert.equal((await signUp({ username: 'csrf_link', email: email3, password: 'Festival2026!' })).status, 201);
    const link = new URL(latestVerificationLink(email3));

    const res = await verify(link.search, { Origin: 'https://evil.example' });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error, 'INVALID_ORIGIN');
    assert.equal(authDb.user.find((u) => u.email === email3).emailVerified, false);
  });

  it('refuses unknown body fields (400)', async () => {
    const res = await fetch(`${baseUrl}/usersignup/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'x', emailVerified: true }),
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'VALIDATION_ERROR');
  });
});

describe('POST /usersignup/resend-verification', () => {
  const email = 'pending.user@example.gr';
  const expectedBody = (address) => ({
    success: true,
    data: { email: address },
    error: null,
    message: 'If an account with this email exists and is not verified yet, a new verification link has been sent.',
  });

  before(async () => {
    const res = await signUp({ username: 'pending_user', email, password: 'Festival2026!' });
    assert.equal(res.status, 201);
  });

  it('sends a new working verification link to an unverified account', async () => {
    const sentBefore = verificationMailCount(email);

    const res = await resend({ email: '  Pending.User@Example.GR ' });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), expectedBody(email));
    assert.equal(verificationMailCount(email), sentBefore + 1);

    const link = new URL(latestVerificationLink(email));
    assert.equal(link.pathname, '/verify-email');
    const verified = await verify(link.search);
    assert.equal(verified.status, 200);
    assert.equal(authDb.user.find((u) => u.email === email).emailVerified, true);
  });

  it('answers identically for an already verified email and sends nothing', async () => {
    const sentBefore = verificationMailCount(email);
    const res = await resend({ email });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), expectedBody(email));
    assert.equal(verificationMailCount(email), sentBefore);
  });

  it('answers identically for an unknown email and sends nothing', async () => {
    const res = await resend({ email: 'nobody@example.gr' });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), expectedBody('nobody@example.gr'));
    assert.equal(verificationMailCount('nobody@example.gr'), 0);
  });

  it('takes at least ~500 ms regardless of the email, so timing reveals nothing', async () => {
    const start = Date.now();
    await resend({ email: 'nobody.else@example.gr' });
    assert.ok(Date.now() - start >= 450, 'response was padded to the minimum duration');
  });

  it('returns 400 VALIDATION_ERROR for a missing or invalid email', async () => {
    for (const body of [{}, { email: 'not-an-email' }, { email: 42 }]) {
      const res = await resend(body);
      assert.equal(res.status, 400);
      assert.equal((await res.json()).error, 'VALIDATION_ERROR');
    }
  });

  it('is protected by the auth rate limiter', async () => {
    const res = await resend({});
    assert.match(res.headers.get('ratelimit-policy') ?? '', /q=1000/);
  });
});
