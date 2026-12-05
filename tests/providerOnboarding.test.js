/**
 * Integration tests for provider onboarding:
 *   - POST /providersignup                                  a guest applies (account + PENDING request)
 *   - GET  /providers/registration-requests                 admin list
 *   - GET  /providers/registration-requests/{id}/documents  admin
 *   - PUT  /providers/registration-requests/{id}/status     admin approves (role -> PROVIDER) or rejects
 * Run with: npm test
 */
import { authDb, linkOf, openEmailLink, sessionCookieForMockUser, startServer, apiClient } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { getDevOutbox } = await import('../services/emailService.js');
const { users } = await import('../data/users.js');
const { registrationRequests } = await import('../data/registrationRequests.js');
const { purgeUnverifiedAccounts } = await import('../services/authService.js');
const { auth } = await import('../config/auth.js');
const { reviewRegistrationRequest, submitProviderSignup } = await import('../services/providerRegistrationService.js');

const PASSWORD = 'Provider-Passw0rd!';

let server;
let api;
let admin;
let normalUser;

const lastMail = (to, subjectStart) => getDevOutbox().filter((m) => m.to === to && m.subject.startsWith(subjectStart)).at(-1);
/** Opens the (only) link of an email the way its frontend page does (see openEmailLink). */
const open = (mail) => openEmailLink(api, linkOf(mail));
const accountByEmail = (email) => authDb.user.find((u) => u.email === email);
const requestByEmail = (email) => registrationRequests.find((r) => r.email === email);

/** A valid /providersignup body; override any field. */
const application = (overrides = {}) => ({
  fullName: 'Ελένη Μαρκάκη',
  organization: 'Πολιτιστικός Σύλλογος Χανίων',
  email: 'chania@example.gr',
  phone: '+30 2821 055443',
  area: 'Χανιά',
  password: PASSWORD,
  verificationFiles: ['https://docs.example.gr/chania/charter.pdf', 'https://docs.example.gr/chania/id%20card.pdf'],
  ...overrides,
});

const apply = (body) => api('/providersignup', { method: 'POST', body });
const review = (id, body, cookie = admin) => api(`/providers/registration-requests/${id}/status`, { method: 'PUT', cookie, body });

/** POST /login without following the redirect. */
const login = (email) =>
  fetch(`${server.baseUrl}/login`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });

/** Applies, verifies the email and returns the request id and account. */
async function verifiedApplicant(overrides) {
  const body = application(overrides);
  assert.equal((await apply(body)).status, 201);
  assert.equal((await open(lastMail(body.email, 'Verify'))).status, 200, 'email verified');
  return { request: requestByEmail(body.email), account: accountByEmail(body.email), body };
}

before(async () => {
  server = await startServer();
  api = apiClient(server.baseUrl);
  admin = await sessionCookieForMockUser(1);
  normalUser = await sessionCookieForMockUser(2);
});

after(() => server.close());

describe('POST /providersignup', () => {
  it('creates a USER account with a generated username, a PENDING request with documents, and a verification email', async () => {
    const res = await apply(application());
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.deepEqual(body.data, { email: 'chania@example.gr', status: 'PENDING' });

    const account = accountByEmail('chania@example.gr');
    assert.equal(account.username, 'politistikos_syllogos', 'transliterated from the Greek organization name');
    assert.equal(account.role, 'USER', 'not a provider before approval');
    assert.equal(account.name, 'Ελένη Μαρκάκη');
    assert.equal(account.emailVerified, false);
    assert.ok(lastMail('chania@example.gr', 'Verify'), 'verification email sent');

    const listed = (await (await api('/providers/registration-requests?status=PENDING', { cookie: admin })).json()).data;
    const request = listed.find((r) => r.email === 'chania@example.gr');
    assert.equal(request.userId, Number(account.id));
    assert.equal(request.username, 'politistikos_syllogos');
    assert.equal(request.emailVerified, false);
    assert.equal(request.documentCount, 2);
    assert.equal(request.providerName, 'Πολιτιστικός Σύλλογος Χανίων');

    const docs = (await (await api(`/providers/registration-requests/${request.id}/documents`, { cookie: admin })).json()).data;
    assert.deepEqual(docs.map((d) => d.name), ['charter.pdf', 'id card.pdf']);
    assert.ok(docs.every((d) => d.requestId === request.id && d.url.startsWith('https://')));
  });

  it('adds a suffix when the generated username is taken', async () => {
    assert.equal((await apply(application({ organization: 'Δήμος Θεσσαλονίκης', email: 'thess2@example.gr' }))).status, 201);
    assert.equal(accountByEmail('thess2@example.gr').username, 'dimos_thessalonikis_2', 'dimos_thessalonikis is a mock provider');
  });

  it('answers the same for an already-registered email, creates nothing and notifies the owner', async () => {
    const requestsBefore = registrationRequests.length;
    const fresh = await (await apply(application({ email: 'fresh-applicant@example.gr', organization: 'Fresh Org' }))).json();
    const existing = await (await apply(application({ email: 'giannis.k@gmail.com', organization: 'Other Org' }))).json();

    assert.deepEqual(Object.keys(existing.data), Object.keys(fresh.data));
    assert.equal(existing.data.status, fresh.data.status);
    assert.equal(existing.message, fresh.message);
    assert.equal(registrationRequests.length, requestsBefore + 1, 'only the fresh applicant got a request');
    assert.equal(requestByEmail('giannis.k@gmail.com'), undefined);
    assert.ok(lastMail('giannis.k@gmail.com', 'Sign-up attempt'), 'the real owner is notified');
  });

  it('validates every field and rejects unknown ones', async () => {
    const cases = [
      { verificationFiles: [] },
      { verificationFiles: 'https://docs.example.gr/a.pdf' },
      { verificationFiles: ['http://docs.example.gr/a.pdf'] },
      { verificationFiles: ['javascript:alert(1)'] },
      { verificationFiles: Array.from({ length: 6 }, (_, i) => `https://docs.example.gr/${i}.pdf`) },
      { phone: '12-34' },
      { email: 'not-an-email' },
      { password: 'short' },
      { fullName: '' },
      { organization: 'x'.repeat(201) },
      { role: 'PROVIDER' },
    ];
    for (const overrides of cases) {
      const res = await apply(application({ email: 'invalid@example.gr', ...overrides }));
      assert.equal(res.status, 400, JSON.stringify(overrides));
      assert.equal((await res.json()).error, 'VALIDATION_ERROR');
    }
    assert.equal(accountByEmail('invalid@example.gr'), undefined, 'no account created');
  });
});

describe('PUT /providers/registration-requests/{id}/status', () => {
  it('approves only a verified applicant; the account becomes a PROVIDER immediately', async () => {
    const body = application({ email: 'approve-me@example.gr', organization: 'Σύλλογος Ρεθύμνου' });
    assert.equal((await apply(body)).status, 201);
    const request = requestByEmail(body.email);

    const early = await review(request.id, { status: 'APPROVED' });
    assert.equal(early.status, 409);
    assert.equal((await early.json()).error, 'EMAIL_NOT_VERIFIED');

    assert.equal((await open(lastMail(body.email, 'Verify'))).status, 200);
    const beforeApproval = await login(body.email);
    assert.match(beforeApproval.headers.get('location'), /^\/users\//, 'a normal user until approved');
    const cookie = beforeApproval.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const id = Number(accountByEmail(body.email).id);
    assert.equal((await api(`/providers/${id}`, { cookie })).status, 403, 'no provider page yet');

    const res = await review(request.id, { status: 'APPROVED' });
    assert.equal(res.status, 200);
    const reviewed = (await res.json()).data;
    assert.equal(reviewed.status, 'APPROVED');
    assert.equal(reviewed.reviewedBy, 1);

    assert.equal(accountByEmail(body.email).role, 'PROVIDER', 'auth store');
    const profile = users.find((u) => u.id === id);
    assert.equal(profile.role, 'PROVIDER', 'users.js mirror');
    assert.deepEqual({ organization: profile.organization, phone: profile.phone, area: profile.area },
      { organization: 'Σύλλογος Ρεθύμνου', phone: '+30 2821 055443', area: 'Χανιά' });

    assert.equal((await api(`/providers/${id}`, { cookie })).status, 200, 'the same session is now a provider');
    assert.equal((await login(body.email)).headers.get('location'), `/providers/${id}`, 'next login lands on the provider page');
    const mail = lastMail(body.email, 'Your provider account was approved');
    assert.match(mail.text, new RegExp(accountByEmail(body.email).username), 'the generated username is in the email');
  });

  it('rejects with a required note; the account stays a USER and is told why', async () => {
    const { request, body } = await verifiedApplicant({ email: 'reject-me@example.gr', organization: 'Rejected Org' });

    const noNote = await review(request.id, { status: 'REJECTED' });
    assert.equal(noNote.status, 400);

    const res = await review(request.id, { status: 'REJECTED', adminNote: 'The charter is not signed.' });
    assert.equal(res.status, 200);
    assert.equal(accountByEmail(body.email).role, 'USER');
    assert.match(lastMail(body.email, 'Your provider registration was not approved').text, /The charter is not signed\./);

    const again = await review(request.id, { status: 'APPROVED' });
    assert.equal(again.status, 409);
    assert.equal((await again.json()).error, 'REQUEST_ALREADY_REVIEWED');
  });

  it('refuses to approve a banned applicant or a request without an account', async () => {
    const { request, account } = await verifiedApplicant({ email: 'banned-applicant@example.gr', organization: 'Banned Org' });
    account.isBanned = true;
    const banned = await review(request.id, { status: 'APPROVED' });
    assert.equal(banned.status, 409);
    assert.equal((await banned.json()).error, 'ACCOUNT_BANNED');
    account.isBanned = false;

    const legacy = await review(5, { status: 'APPROVED' }); // mock request without an account
    assert.equal(legacy.status, 409);
    assert.equal((await legacy.json()).error, 'ACCOUNT_MISSING');
  });

  it('validates the decision', async () => {
    for (const body of [{}, { status: 'PENDING' }, { status: 'APPROVED', extra: 1 }, { status: 'REJECTED', adminNote: 'x'.repeat(1001) }]) {
      assert.equal((await review(5, body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await review(99999, { status: 'APPROVED' })).status, 404);
  });
});

describe('admin review routes', () => {
  it('are for admins only (401 guest, 403 others) on every route', async () => {
    for (const [method, path] of [
      ['GET', '/providers/registration-requests'],
      ['GET', '/providers/registration-requests/1/documents'],
      ['PUT', '/providers/registration-requests/5/status'],
    ]) {
      const body = method === 'PUT' ? { status: 'APPROVED' } : undefined;
      assert.equal((await api(path, { method, body })).status, 401, `${method} ${path} guest`);
      assert.equal((await api(path, { method, body, cookie: normalUser })).status, 403, `${method} ${path} user`);
    }
  });

  it('validates filters and ids, and answers 404 for an unknown request', async () => {
    assert.equal((await api('/providers/registration-requests?status=DONE', { cookie: admin })).status, 400);
    assert.equal((await api('/providers/registration-requests?sort=id', { cookie: admin })).status, 400);
    assert.equal((await api('/providers/registration-requests/99999/documents', { cookie: admin })).status, 404);
    assert.equal((await api('/providers/registration-requests/abc/documents', { cookie: admin })).status, 400);
    assert.equal((await api('/providers/registration-requests', { method: 'POST', cookie: admin })).status, 405);
  });

  it('filters the list by status', async () => {
    const approved = (await (await api('/providers/registration-requests?status=APPROVED', { cookie: admin })).json()).data;
    assert.ok(approved.length >= 4);
    assert.ok(approved.every((r) => r.status === 'APPROVED'));
  });
});

describe('withdrawal', () => {
  it("never withdraws a pending application when someone signs up again with the applicant's email", async () => {
    const email = 'kept-applicant@example.gr';
    assert.equal((await apply(application({ email, organization: 'Kept Org' }))).status, 201);
    const request = requestByEmail(email);
    const account = accountByEmail(email);
    assert.equal(request.status, 'PENDING');

    // A second application and a plain user sign-up with the same (still unverified) email.
    assert.equal((await apply(application({ email, organization: 'Interloper Org' }))).status, 201);
    const userSignUp = await api('/usersignup', { method: 'POST', body: { username: 'kept_interloper', email, password: PASSWORD } });
    assert.equal(userSignUp.status, 201);

    assert.equal(accountByEmail(email).id, account.id, 'the applicant account is untouched');
    assert.equal(requestByEmail(email), request, 'the same request is still there');
    assert.equal(request.status, 'PENDING');
    assert.equal(registrationRequests.filter((r) => r.email === email).length, 1, 'no second request');
  });

  it('withdraws the PENDING request when the unverified applicant is purged', async () => {
    assert.equal((await apply(application({ email: 'never-verified@example.gr', organization: 'Ghost Org' }))).status, 201);
    assert.ok(requestByEmail('never-verified@example.gr'));
    accountByEmail('never-verified@example.gr').createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000);

    assert.ok((await purgeUnverifiedAccounts()) >= 1);
    assert.equal(accountByEmail('never-verified@example.gr'), undefined);
    assert.equal(requestByEmail('never-verified@example.gr'), undefined, 'request withdrawn by the delete hook');
  });
});

describe('providerRegistrationService edge cases', () => {
  it('falls back to "Document N" when a document URL has malformed percent-encoding or no filename', async () => {
    const email = 'doc-fallback@example.gr';
    const res = await apply(application({
      email,
      organization: 'Doc Fallback Org',
      verificationFiles: ['https://docs.example.gr/bad%E0%A4%A.pdf', 'https://docs.example.gr/'],
    }));
    assert.equal(res.status, 201);

    const request = requestByEmail(email);
    const docs = (await (await api(`/providers/registration-requests/${request.id}/documents`, { cookie: admin })).json()).data;
    assert.deepEqual(docs.map((d) => d.name), ['Document 1', 'Document 2']);
  });

  it('retries the next username candidate on a race-condition USERNAME_IS_ALREADY_TAKEN error', async (t) => {
    const now = new Date();
    authDb.user.push({
      id: '9801',
      name: 'Race Holder',
      email: 'race-holder@example.gr',
      emailVerified: true,
      image: null,
      username: 'race_org',
      displayUsername: 'race_org',
      role: 'USER',
      isBanned: false,
      createdAt: now,
      updatedAt: now,
    });

    const context = await auth.$context;
    const originalFindOne = context.adapter.findOne.bind(context.adapter);
    let fakedOnce = false;
    t.mock.method(context.adapter, 'findOne', async (query) => {
      if (!fakedOnce && query?.model === 'user' && query?.where?.[0]?.field === 'username' && query.where[0].value === 'race_org') {
        fakedOnce = true;
        return null;
      }
      return originalFindOne(query);
    });

    const result = await submitProviderSignup(application({
      email: 'race-retry@example.gr',
      organization: 'Race Org',
    }));
    assert.deepEqual(result, { email: 'race-retry@example.gr', status: 'PENDING' });
    assert.equal(accountByEmail('race-retry@example.gr')?.username, 'race_org_2');
  });

  it('rethrows non-username-collision errors from registerAccount', async () => {
    await assert.rejects(
      () => submitProviderSignup(application({
        email: 'short-pw@example.gr',
        organization: 'Short Pw Org',
        password: '123',
      })),
    );
  });

  it('throws 409 USERNAME_UNAVAILABLE when every generated username candidate is taken', async (t) => {
    const context = await auth.$context;
    t.mock.method(context.adapter, 'findOne', async () => ({ id: 'taken' }));

    await assert.rejects(
      () => submitProviderSignup(application({
        email: 'exhausted@example.gr',
        organization: 'Exhausted Org',
      })),
      (err) => err.statusCode === 409 && err.code === 'USERNAME_UNAVAILABLE',
    );
  });

  it('rejects invalid review statuses when reviewRegistrationRequest is called directly', async () => {
    const email = 'direct-review@example.gr';
    assert.equal((await apply(application({ email, organization: 'Direct Review Org' }))).status, 201);
    const request = requestByEmail(email);

    await assert.rejects(
      () => reviewRegistrationRequest(request.id, { status: 'PENDING' }, { id: 1 }),
      (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR',
    );
  });
});
