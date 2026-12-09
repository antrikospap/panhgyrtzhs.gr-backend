/**
 * Integration tests for account self-service:
 *   - PUT    /users/{username}                      username, email (two-step) and password changes
 *   - POST   /email-change { token }                the two email-change steps (the links open the frontend)
 *   - DELETE /users/{username}                      account deletion
 *   - GET/DELETE /users/{username}/sessions[/{id}]  session management
 * Accounts are created through the real sign-up + verification flow, so every account has its
 * application profile like a real one.
 * Run with: npm test
 */
import { authDb, linkOf, openEmailLink, sessionCookieForMockUser, startServer, apiClient } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { getDevOutbox } = await import('../services/emailService.js');
const { interests } = await import('../data/interests.js');

const PASSWORD = 'Original-Passw0rd!';
const NEW_PASSWORD = 'Brand-New-Passw0rd!';

let server;
let api;

/** The most recent email to `to` whose subject starts with `subjectStart`. */
const lastMail = (to, subjectStart) =>
  getDevOutbox().filter((m) => m.to === to && m.subject.startsWith(subjectStart)).at(-1);

/** How many emails were sent to `to`. */
const mailCount = (to) => getDevOutbox().filter((m) => m.to === to).length;

/** The path + query of the (only) link in an email. */
function linkPath(mail) {
  assert.ok(mail, 'the email was sent');
  const url = new URL(mail.text.match(/https?:\/\/\S+/)[0]);
  return `${url.pathname}${url.search}`;
}

/** Opens the (only) link of an email the way its frontend page does (see openEmailLink). */
const open = (mail, options) => openEmailLink(api, linkOf(mail), options);

/** The token of the (only) link in an email. */
const linkToken = (mail) => new URL(`http://x${linkPath(mail)}`).searchParams.get('token');

/** POST /login; returns the session Cookie header value, or null when the login was rejected. */
async function login(body) {
  const res = await fetch(`${server.baseUrl}/login`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (res.status !== 303) return null;
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

/** The session cookie set by a response, as a Cookie header value. */
function cookieFrom(res) {
  const cookie = res.headers.getSetCookie().find((c) => c.includes('session_token='));
  assert.ok(cookie, 'a session cookie is set');
  return cookie.split(';')[0];
}

/** Signs up, verifies the email and logs in. Returns the account and a session cookie. */
async function createAccount(username) {
  const email = `${username.replace(/_/g, '-')}@example.gr`;
  const signUp = await api('/usersignup', { method: 'POST', body: { username, email, password: PASSWORD } });
  assert.equal(signUp.status, 201);
  assert.equal((await open(lastMail(email, 'Verify'))).status, 200, 'email verified');
  const cookie = await login({ email, password: PASSWORD });
  assert.ok(cookie, 'logged in');
  return { username, email, cookie };
}

/** PUT /users/{username}. */
const updateAccount = (username, cookie, body) => api(`/users/${username}`, { method: 'PUT', cookie, body });

before(async () => {
  server = await startServer();
  api = apiClient(server.baseUrl);
});

after(() => server.close());

describe('PUT /users/{username}: username', () => {
  it('changes the username: new URL, new login name, old name freed', async () => {
    const account = await createAccount('rename_me');
    const res = await updateAccount('rename_me', account.cookie, { new_username: 'Renamed_User', current_password: PASSWORD });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.username, 'renamed_user', 'stored lowercase');
    assert.equal(body.data.accountUrl, '/users/renamed_user');
    assert.deepEqual(body.data.changes, { usernameChanged: true, emailChangeRequested: false, passwordChanged: false });
    assert.equal(res.headers.get('location'), '/users/renamed_user');

    assert.equal((await api('/users/renamed_user', { cookie: account.cookie })).status, 200, 'same session, new URL');
    assert.equal((await api('/users/rename_me', { cookie: account.cookie })).status, 403, 'old URL is no longer theirs');
    assert.ok(await login({ username: 'renamed_user', password: PASSWORD }), 'logs in with the new username');
    assert.equal(await login({ username: 'rename_me', password: PASSWORD }), null, 'old username no longer works');
  });

  it('refuses a username that is taken and changes nothing', async () => {
    const account = await createAccount('wants_taken');
    const res = await updateAccount('wants_taken', account.cookie, { new_username: 'eleni_p', current_password: PASSWORD });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'USERNAME_IS_ALREADY_TAKEN');
    assert.equal((await api('/users/wants_taken', { cookie: account.cookie })).status, 200);
  });

  it('requires the current password for a username change (400 without, 403 when wrong) and changes nothing', async () => {
    const account = await createAccount('needs_pass');
    const missing = await updateAccount('needs_pass', account.cookie, { new_username: 'stolen_name' });
    assert.equal(missing.status, 400);
    const missingBody = await missing.json();
    assert.equal(missingBody.error, 'VALIDATION_ERROR');
    assert.match(missingBody.message, /current_password/);

    const wrong = await updateAccount('needs_pass', account.cookie, { new_username: 'stolen_name', current_password: 'wrong-password' });
    assert.equal(wrong.status, 403);
    assert.equal((await wrong.json()).error, 'INVALID_PASSWORD');

    assert.equal((await api('/users/needs_pass', { cookie: account.cookie })).status, 200, 'username unchanged');
    assert.equal(await login({ username: 'stolen_name', password: PASSWORD }), null, 'the new name was never taken');
  });

  it('validates the input: invalid username, no change requested, unknown field', async () => {
    const account = await createAccount('validate_me');
    for (const body of [{ new_username: 'x' }, {}, { current_password: PASSWORD }, { new_username: 'ok_name', role: 'ADMIN' }]) {
      const res = await updateAccount('validate_me', account.cookie, body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal((await res.json()).error, 'VALIDATION_ERROR');
    }
  });
});

describe('PUT /users/{username}: password', () => {
  it('changes the password, logs out every other device and keeps this one logged in', async () => {
    const account = await createAccount('pass_changer');
    const otherDevice = await login({ email: account.email, password: PASSWORD });

    const res = await updateAccount('pass_changer', account.cookie, { new_password: NEW_PASSWORD, current_password: PASSWORD });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).data.changes.passwordChanged, true);

    const thisDevice = cookieFrom(res);
    assert.equal((await api('/users/pass_changer', { cookie: thisDevice })).status, 200, 'this device stays logged in');
    assert.equal((await api('/users/pass_changer', { cookie: otherDevice })).status, 401, 'other device logged out');
    assert.equal(await login({ email: account.email, password: PASSWORD }), null, 'old password rejected');
    assert.ok(await login({ email: account.email, password: NEW_PASSWORD }), 'new password works');
    assert.ok(lastMail(account.email, 'Your password was changed'), 'the owner is notified');
  });

  it('requires the right current password, and a different new one', async () => {
    const account = await createAccount('pass_checker');
    const cases = [
      [{ new_password: NEW_PASSWORD }, 400, 'VALIDATION_ERROR'],
      [{ new_password: NEW_PASSWORD, current_password: 'wrong-password' }, 403, 'INVALID_PASSWORD'],
      [{ new_password: PASSWORD, current_password: PASSWORD }, 400, 'PASSWORD_UNCHANGED'],
      [{ new_password: 'short', current_password: PASSWORD }, 400, 'VALIDATION_ERROR'],
    ];
    for (const [body, status, error] of cases) {
      const res = await updateAccount('pass_checker', account.cookie, body);
      assert.equal(res.status, status, JSON.stringify(body));
      assert.equal((await res.json()).error, error);
    }
    assert.ok(await login({ email: account.email, password: PASSWORD }), 'password unchanged');
  });

  it('applies nothing when the current password is wrong, even for the username', async () => {
    const account = await createAccount('all_or_nothing');
    const res = await updateAccount('all_or_nothing', account.cookie, {
      new_username: 'changed_anyway',
      new_password: NEW_PASSWORD,
      current_password: 'wrong-password',
    });
    assert.equal(res.status, 403);
    assert.equal((await api('/users/all_or_nothing', { cookie: account.cookie })).status, 200, 'username unchanged');
  });
});

describe('PUT /users/{username}: email (two steps)', () => {
  it('approval by the current inbox, then confirmation by the new inbox, then the email changes', async () => {
    const account = await createAccount('email_mover');
    const newEmail = 'moved-here@example.gr';

    const res = await updateAccount('email_mover', account.cookie, { new_email: newEmail, current_password: PASSWORD });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.changes.emailChangeRequested, true);
    assert.equal(body.data.email, account.email, 'not changed before the links are opened');

    const approval = lastMail(account.email, 'Approve your email change');
    assert.match(approval.text, /moved-here@example\.gr/);
    assert.match(linkPath(approval), /^\/email-change\?token=/);
    assert.equal(mailCount(newEmail), 0, 'nothing goes to the new address before the approval');

    const approved = await open(approval);
    assert.equal(approved.status, 200);
    assert.deepEqual((await approved.json()).data, { step: 'approved', newEmail, emailChanged: false });

    const confirmation = lastMail(newEmail, 'Confirm your new email address');
    const changed = await open(confirmation);
    assert.equal(changed.status, 200);
    assert.deepEqual((await changed.json()).data, { step: 'changed', newEmail, emailChanged: true });

    const profile = await (await api('/users/email_mover', { cookie: account.cookie })).json();
    assert.equal(profile.data.email, newEmail, 'profile (data/users.js) updated');
    assert.ok(await login({ email: newEmail, password: PASSWORD }), 'logs in with the new email (still verified)');
    assert.equal(await login({ email: account.email, password: PASSWORD }), null, 'old email no longer works');

    assert.equal((await open(confirmation)).status, 400, 'the confirmation link cannot be reused');
  });

  it('answers the same for an address that is already registered, and sends no email', async () => {
    const account = await createAccount('email_taken');
    const before = mailCount(account.email);
    const res = await updateAccount('email_taken', account.cookie, { new_email: 'eleni.p@gmail.com', current_password: PASSWORD });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).data.changes.emailChangeRequested, true);
    assert.equal(mailCount(account.email), before, 'no approval email');
  });

  it('refuses to finish when the new address was registered after the approval (no two accounts per email)', async () => {
    const account = await createAccount('email_raced');
    const newEmail = 'race-target@example.gr';
    await updateAccount('email_raced', account.cookie, { new_email: newEmail, current_password: PASSWORD });
    await open(lastMail(account.email, 'Approve your email change'));
    const confirmation = lastMail(newEmail, 'Confirm your new email address');

    const signUp = await api('/usersignup', { method: 'POST', body: { username: 'race_winner', email: newEmail, password: PASSWORD } });
    assert.equal(signUp.status, 201);

    const res = await open(confirmation);
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error, 'EMAIL_UNAVAILABLE');
    assert.equal(authDb.user.filter((u) => u.email === newEmail).length, 1, 'one account per email');
    assert.ok(await login({ email: account.email, password: PASSWORD }), 'old email still works');
  });

  it('requires the current password and a different email', async () => {
    const account = await createAccount('email_checks');
    const cases = [
      [{ new_email: 'other@example.gr' }, 400, 'VALIDATION_ERROR'],
      [{ new_email: 'other@example.gr', current_password: 'wrong-password' }, 403, 'INVALID_PASSWORD'],
      [{ new_email: account.email.toUpperCase(), current_password: PASSWORD }, 400, 'EMAIL_UNCHANGED'],
      [{ new_email: 'not-an-email', current_password: PASSWORD }, 400, 'VALIDATION_ERROR'],
    ];
    for (const [body, status, error] of cases) {
      const res = await updateAccount('email_checks', account.cookie, body);
      assert.equal(res.status, status, JSON.stringify(body));
      assert.equal((await res.json()).error, error);
    }
  });

  it('keeps sign-up links and email-change links apart', async () => {
    const account = await createAccount('link_mixer');
    await updateAccount('link_mixer', account.cookie, { new_email: 'mixer-new@example.gr', current_password: PASSWORD });
    const changeToken = linkToken(lastMail(account.email, 'Approve your email change'));
    const signUpToken = linkToken(lastMail(account.email, 'Verify'));

    const post = (path, token) => api(path, { method: 'POST', body: { token } });
    assert.equal((await post('/usersignup/verify', changeToken)).status, 400);
    assert.equal((await post('/email-change', signUpToken)).status, 400);
    assert.equal((await post('/email-change', 'garbage')).status, 400);
  });

  it('refuses an email-change link opened while logged in to another account', async () => {
    const account = await createAccount('link_owner');
    const intruder = await createAccount('link_intruder');
    await updateAccount('link_owner', account.cookie, { new_email: 'owner-new@example.gr', current_password: PASSWORD });

    const res = await open(lastMail(account.email, 'Approve your email change'), { cookie: intruder.cookie });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error, 'WRONG_ACCOUNT');
  });
});

describe('DELETE /users/{username}', () => {
  it('deletes the account after the password check: logged out everywhere, name and email freed', async () => {
    const account = await createAccount('delete_me');
    const otherDevice = await login({ email: account.email, password: PASSWORD });
    const userId = Number(authDb.user.find((u) => u.email === account.email).id);
    interests.push({ userId, eventId: 101, interested: true });

    const res = await api('/users/delete_me', { method: 'DELETE', cookie: account.cookie, body: { current_password: PASSWORD } });
    assert.equal(res.status, 200);
    assert.match(res.headers.getSetCookie().find((c) => c.includes('session_token=')) ?? '', /Max-Age=0/, 'cookie cleared');

    assert.equal((await api('/users/delete_me', { cookie: otherDevice })).status, 401, 'other device logged out');
    assert.equal(await login({ email: account.email, password: PASSWORD }), null);
    assert.equal(authDb.user.some((u) => u.email === account.email), false);
    assert.equal(interests.some((i) => i.userId === userId), false, "the user's interests are removed");
    assert.ok(lastMail(account.email, 'Your account was deleted'), 'the former owner is notified');

    const again = await api('/usersignup', { method: 'POST', body: { username: 'delete_me', email: account.email, password: PASSWORD } });
    assert.equal(again.status, 201, 'username and email can be registered again');
  });

  it('requires the right password and keeps the account otherwise', async () => {
    const account = await createAccount('keep_me');
    const wrong = await api('/users/keep_me', { method: 'DELETE', cookie: account.cookie, body: { current_password: 'wrong-password' } });
    assert.equal(wrong.status, 403);
    assert.equal((await wrong.json()).error, 'INVALID_PASSWORD');
    const missing = await api('/users/keep_me', { method: 'DELETE', cookie: account.cookie, body: {} });
    assert.equal(missing.status, 400);
    assert.equal((await api('/users/keep_me', { cookie: account.cookie })).status, 200, 'account still there');
  });

  it('refuses a provider that still owns events, and the last admin', async () => {
    const provider = await sessionCookieForMockUser(5);
    const res = await api('/users/dimos_thessalonikis', { method: 'DELETE', cookie: provider, body: { current_password: 'x' } });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error, 'ACCOUNT_HAS_EVENTS');

    const admin = await sessionCookieForMockUser(1);
    const otherAdmins = authDb.user.filter((u) => u.role === 'ADMIN' && u.id !== '1');
    const previousBanState = otherAdmins.map((u) => u.isBanned);
    for (const otherAdmin of otherAdmins) otherAdmin.isBanned = true;
    try {
      const last = await api('/users/admin_maria', { method: 'DELETE', cookie: admin, body: { current_password: 'x' } });
      assert.equal(last.status, 409);
      assert.equal((await last.json()).error, 'LAST_ADMIN');
    } finally {
      otherAdmins.forEach((otherAdmin, idx) => {
        otherAdmin.isBanned = previousBanState[idx];
      });
    }
  });
});

describe('owner only', () => {
  it("never lets an admin (or anyone else) change or delete another user's account", async () => {
    const account = await createAccount('protected_one');
    const admin = await sessionCookieForMockUser(1);
    const other = await createAccount('nosy_other');
    for (const cookie of [admin, other.cookie]) {
      assert.equal((await updateAccount('protected_one', cookie, { new_username: 'hijacked', current_password: PASSWORD })).status, 403);
      assert.equal((await api('/users/protected_one', { method: 'DELETE', cookie, body: { current_password: PASSWORD } })).status, 403);
      assert.equal((await api('/users/protected_one/sessions', { cookie })).status, 403);
      assert.equal((await api('/users/protected_one/sessions', { method: 'DELETE', cookie })).status, 403);
    }
    assert.equal((await api('/users/protected_one', { cookie: account.cookie })).status, 200, 'account untouched');
    assert.equal((await api('/users/admin_maria', { cookie: admin })).status, 200, "the admin's own account untouched");
  });

  it('requires a session for every session-management method (401)', async () => {
    for (const method of ['GET', 'DELETE', 'POST']) {
      assert.equal((await api('/users/giannis_k/sessions', { method })).status, 401, method);
    }
  });
});

describe('/users/{username}/sessions', () => {
  it('lists the active sessions, marks the current one and never exposes session tokens', async () => {
    const account = await createAccount('many_devices');
    await login({ email: account.email, password: PASSWORD });

    const res = await api('/users/many_devices/sessions', { cookie: account.cookie });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const { data } = await res.json();
    assert.equal(data.length, 2);
    assert.equal(data.filter((s) => s.current).length, 1);
    assert.deepEqual(Object.keys(data[0]).sort(), ['createdAt', 'current', 'expiresAt', 'id', 'ipAddress', 'lastActiveAt', 'userAgent']);

    const userId = authDb.user.find((u) => u.email === account.email).id;
    const tokens = authDb.session.filter((s) => s.userId === userId).map((s) => s.token);
    const raw = JSON.stringify(data);
    for (const token of tokens) assert.equal(raw.includes(token), false, 'no session token in the response');
  });

  it('logs out one other device, but not the current one or someone else\'s', async () => {
    const account = await createAccount('one_device_out');
    const otherDevice = await login({ email: account.email, password: PASSWORD });
    const { data } = await (await api('/users/one_device_out/sessions', { cookie: account.cookie })).json();
    const current = data.find((s) => s.current);
    const other = data.find((s) => !s.current);

    const res = await api(`/users/one_device_out/sessions/${other.id}`, { method: 'DELETE', cookie: account.cookie });
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).data, { revoked: 1 });
    assert.equal((await api('/users/one_device_out', { cookie: otherDevice })).status, 401, 'that device is logged out');
    assert.equal((await api('/users/one_device_out', { cookie: account.cookie })).status, 200, 'this device is not');

    const self = await api(`/users/one_device_out/sessions/${current.id}`, { method: 'DELETE', cookie: account.cookie });
    assert.equal(self.status, 400);
    assert.equal((await self.json()).error, 'CURRENT_SESSION');

    assert.equal((await api(`/users/one_device_out/sessions/${other.id}`, { method: 'DELETE', cookie: account.cookie })).status, 404, 'already gone');

    const stranger = await createAccount('session_stranger');
    const strangerSessions = (await (await api('/users/session_stranger/sessions', { cookie: stranger.cookie })).json()).data;
    const foreign = await api(`/users/one_device_out/sessions/${strangerSessions[0].id}`, { method: 'DELETE', cookie: account.cookie });
    assert.equal(foreign.status, 404, "another user's session is not found");
    assert.equal((await api('/users/session_stranger', { cookie: stranger.cookie })).status, 200, 'and stays logged in');
  });

  it('logs out every other device at once', async () => {
    const account = await createAccount('all_out');
    const devices = [await login({ email: account.email, password: PASSWORD }), await login({ email: account.email, password: PASSWORD })];

    const res = await api('/users/all_out/sessions', { method: 'DELETE', cookie: account.cookie });
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).data, { revoked: 2 });
    for (const device of devices) assert.equal((await api('/users/all_out', { cookie: device })).status, 401);
    assert.equal((await api('/users/all_out', { cookie: account.cookie })).status, 200, 'this device stays logged in');
  });

  it('answers unsupported methods with 405', async () => {
    const account = await createAccount('method_tester');
    const res = await api('/users/method_tester/sessions', { method: 'POST', cookie: account.cookie });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'GET, HEAD, DELETE');
  });
});
