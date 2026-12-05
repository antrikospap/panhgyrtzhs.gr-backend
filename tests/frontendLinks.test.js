/**
 * Integration tests for FRONTEND_URL: every email link opens a frontend page (/verify-email,
 * /reset-password, /email-change) that carries the token, keeps a FRONTEND_URL sub-folder, and the
 * token works against the API endpoint the page calls with a POST when the user clicks Confirm.
 * The links never point to the API, and the old GET link endpoints answer 405.
 * Run with: npm test
 */
process.env.FRONTEND_URL = 'http://localhost:5173/app/';

const { startServer, apiClient, openEmailLink } = await import('./helpers.js');
const { describe, it, before, after } = await import('node:test');
const { default: assert } = await import('node:assert/strict');
const { getDevOutbox } = await import('../services/emailService.js');

const PASSWORD = 'Original-Passw0rd!';

let server;
let api;

before(async () => {
  server = await startServer();
  api = apiClient(server.baseUrl);
});

after(() => server.close());

/** The link of the most recent email to `to` whose subject starts with `subjectStart`, as a URL. */
function lastLink(to, subjectStart) {
  const mail = getDevOutbox().filter((m) => m.to === to && m.subject.startsWith(subjectStart)).at(-1);
  assert.ok(mail, `"${subjectStart}" email sent to ${to}`);
  return new URL(mail.text.match(/https?:\/\/\S+/)[0]);
}

/** POST /login; returns the session Cookie header value. */
async function login(email, password) {
  const res = await fetch(`${server.baseUrl}/login`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 303, 'logged in');
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

describe('email links with FRONTEND_URL', () => {
  const email = 'frontend-links@example.gr';
  let cookie;

  it('the verification link opens the frontend /verify-email page, keeping the sub-folder', async () => {
    const res = await api('/usersignup', { method: 'POST', body: { username: 'frontend_links', email, password: PASSWORD } });
    assert.equal(res.status, 201);

    const link = lastLink(email, 'Verify');
    assert.equal(link.origin, 'http://localhost:5173');
    assert.equal(link.pathname, '/app/verify-email');
    const token = link.searchParams.get('token');
    assert.ok(token, 'the link carries the token');

    // Opening the old API link does nothing; the page's Confirm button sends the POST.
    assert.equal((await api(`/usersignup?token=${encodeURIComponent(token)}`)).status, 405, 'a GET never verifies');
    assert.equal((await openEmailLink(api, link)).status, 200, 'email verified (POST /usersignup/verify)');
    cookie = await login(email, PASSWORD);
  });

  it('the password reset link opens /reset-password and its token completes the reset', async () => {
    assert.equal((await api('/password-reset', { method: 'POST', body: { email } })).status, 200);
    const link = lastLink(email, 'Reset');
    assert.equal(link.pathname, '/app/reset-password');
    const token = link.searchParams.get('token');

    assert.equal((await openEmailLink(api, link)).status, 200, 'link checked (GET /password-reset, read-only)');
    const confirm = await api('/password-reset/confirm', { method: 'POST', body: { token, newPassword: 'Reset-Passw0rd!' } });
    assert.equal(confirm.status, 200, 'password reset');
    cookie = await login(email, 'Reset-Passw0rd!');
  });

  it('both email-change links open /email-change and their tokens complete the change (POST)', async () => {
    const newEmail = 'frontend-links-new@example.gr';
    const change = await api('/users/frontend_links', {
      method: 'PUT',
      cookie,
      body: { new_email: newEmail, current_password: 'Reset-Passw0rd!' },
    });
    assert.equal(change.status, 200);

    const approval = lastLink(email, 'Approve');
    assert.equal(approval.pathname, '/app/email-change');
    const approvalToken = approval.searchParams.get('token');
    assert.equal((await api(`/email-change?token=${encodeURIComponent(approvalToken)}`)).status, 405, 'a GET never approves');
    const step1 = await (await openEmailLink(api, approval)).json();
    assert.equal(step1.data.step, 'approved');

    const confirmation = lastLink(newEmail, 'Confirm');
    assert.equal(confirmation.pathname, '/app/email-change');
    const step2 = await (await openEmailLink(api, confirmation)).json();
    assert.equal(step2.data.step, 'changed');
  });

  it('refuses an email-change confirmation sent by another website (403 INVALID_ORIGIN)', async () => {
    const res = await fetch(`${server.baseUrl}/email-change`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ token: 'anything' }),
    });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error, 'INVALID_ORIGIN');
  });
});
