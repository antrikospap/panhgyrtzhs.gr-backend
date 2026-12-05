/**
 * Shared test helpers: environment setup, a running app instance and Better Auth sessions.
 * Import this module FIRST in a test file so the environment is configured before the app loads.
 * (Not a test file itself: npm test only runs tests/**\/*.test.js.)
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.BETTER_AUTH_SECRET ??= randomBytes(32).toString('base64');
process.env.RATE_LIMIT_MAX ??= '1000';
process.env.IMAGE_RATE_LIMIT_MAX ??= '1000';
/** The frontend origin the tests act as (CORS and the origin check trust it). */
export const FRONTEND_ORIGIN = 'http://localhost:5173';
process.env.TRUSTED_ORIGINS ??= FRONTEND_ORIGIN;
// Lift every auth limit, unless the test file set its own value before importing this module.
for (const name of [
  'LOGIN_RATE_LIMIT_MAX',
  'LOGIN_ACCOUNT_RATE_LIMIT_MAX',
  'SIGNUP_RATE_LIMIT_MAX',
  'EMAIL_RATE_LIMIT_MAX',
  'EMAIL_RECIPIENT_RATE_LIMIT_MAX',
  'TOKEN_RATE_LIMIT_MAX',
  'ACCOUNT_PASSWORD_RATE_LIMIT_MAX',
  'EMAIL_CHANGE_RATE_LIMIT_MAX',
  'IMAGE_UPLOAD_RATE_LIMIT_MAX',
]) {
  process.env[name] ??= '1000';
}

const { default: app } = await import('../app.js');
const { auth } = await import('../config/auth.js');
const { authDb } = await import('../data/authStore.js');
const { hashPassword } = await import('../utils/password.js');

export const TEST_PASSWORD = 'Test-Passw0rd!';

/**
 * Starts the app on a random port.
 * @returns {Promise<{baseUrl: string, close: () => Promise<void>}>}
 */
export async function startServer() {
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  return {
    baseUrl: `http://localhost:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/**
 * Signs a user in directly through Better Auth (bypassing POST /login and its rate limits) and returns
 * the Cookie header value.
 * @param {string} email
 * @returns {Promise<string>}
 */
async function signIn(email) {
  const res = await auth.api.signInEmail({ body: { email, password: TEST_PASSWORD }, asResponse: true });
  assert.equal(res.status, 200, `test sign-in for ${email} succeeded`);
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

/**
 * Creates a new verified account with the given role in the auth store and returns its session cookie.
 * @param {{id: string, role: string, isBanned?: boolean}} account
 * @returns {Promise<string>}
 */
export async function sessionCookieFor({ id, role, isBanned = false }) {
  const now = new Date();
  const email = `test-${id}@example.gr`;
  authDb.user.push({
    id, name: `test_${id}`, email, emailVerified: true, image: null,
    username: `test_${id}`, displayUsername: `test_${id}`, role, isBanned, createdAt: now, updatedAt: now,
  });
  authDb.account.push({
    id: `test-acc-${id}`, userId: id, accountId: id, providerId: 'credential',
    password: await hashPassword(TEST_PASSWORD), createdAt: now, updatedAt: now,
  });
  return signIn(email);
}

/**
 * Returns a session cookie for an EXISTING mock user (data/users.js), e.g. provider 5.
 * The user's in-memory password is replaced with TEST_PASSWORD for this test process only.
 * @param {number} userId
 * @returns {Promise<string>}
 */
export async function sessionCookieForMockUser(userId) {
  return signIn(await setMockUserPassword(userId));
}

/**
 * Sets an EXISTING mock user's in-memory password to TEST_PASSWORD (this test process only).
 * @param {number} userId
 * @returns {Promise<string>} the user's login email
 */
export async function setMockUserPassword(userId) {
  const account = authDb.account.find((a) => a.userId === String(userId) && a.providerId === 'credential');
  assert.ok(account, `mock user ${userId} has a credential account`);
  account.password = await hashPassword(TEST_PASSWORD);
  return authDb.user.find((u) => u.id === String(userId)).email;
}

/**
 * fetch wrapper for JSON API calls.
 * @param {string} baseUrl
 * @returns {(path: string, options?: {cookie?: string, method?: string, body?: Object}) => Promise<Response>}
 */
export function apiClient(baseUrl) {
  return (path, { cookie, method = 'GET', body } = {}) =>
    fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(cookie && { Cookie: cookie }),
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    });
}

/**
 * Email links open frontend pages (FRONTEND_URL; http://localhost:5173 in tests). This does what the
 * page does with the link's token once the user clicks Confirm:
 *   .../verify-email   -> POST /usersignup/verify { token }
 *   .../email-change   -> POST /email-change { token }
 *   .../reset-password -> GET /password-reset?token=  (the check; the new password is a separate POST)
 * @param {(path: string, options?: Object) => Promise<Response>} api - from apiClient
 * @param {URL|string} link - the link from the email
 * @param {{cookie?: string}} [options] - the browser's session cookie, if any
 * @returns {Promise<Response>}
 */
export function openEmailLink(api, link, { cookie } = {}) {
  const url = new URL(link);
  const token = url.searchParams.get('token');
  if (url.pathname.endsWith('/verify-email')) return api('/usersignup/verify', { method: 'POST', cookie, body: { token } });
  if (url.pathname.endsWith('/email-change')) return api('/email-change', { method: 'POST', cookie, body: { token } });
  if (url.pathname.endsWith('/reset-password')) return api(`/password-reset?token=${encodeURIComponent(token)}`, { cookie });
  throw new Error(`Not an email link: ${url.href}`);
}

/** The (only) link in an email, as a URL. */
export function linkOf(mail) {
  assert.ok(mail, 'the email was sent');
  return new URL(mail.text.match(/https?:\/\/\S+/)[0]);
}

export { authDb };
