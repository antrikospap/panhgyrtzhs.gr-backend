import { APIError } from 'better-auth/api';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from '../config/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { AuthRules, UserRole } from '../config/constants.js';
import { readEmailTokenPayload } from '../utils/emailTokens.js';

/**
 * Deletes a still-unverified account registered with this email, if there is one.
 * Called before sign-up so that the person who actually controls the inbox can always register:
 * whoever signed up earlier without verifying (possibly someone else using this email) loses the
 * pending account, and the verification link sent for it stops working (the token is bound to the
 * deleted account's id). Verified accounts are never touched.
 * @param {string} normalizedEmail
 */
async function discardUnverifiedAccount(normalizedEmail) {
  const context = await auth.$context;
  const existing = await context.internalAdapter.findUserByEmail(normalizedEmail);
  if (existing && !existing.user.emailVerified) {
    await context.internalAdapter.deleteUser(existing.user.id);
  }
}

/**
 * Better Auth sign-in error codes (email and username sign-in) that all mean "login rejected".
 * They are answered with one standard message so the response never reveals whether the account
 * exists, the password was right, the email is unverified or the account is banned
 * (a banned account cannot get a session).
 */
const REJECTED_LOGIN_CODES = new Set([
  'INVALID_EMAIL_OR_PASSWORD',
  'INVALID_USERNAME_OR_PASSWORD',
  'INVALID_EMAIL',
  'INVALID_USERNAME',
  'USERNAME_TOO_SHORT',
  'USERNAME_TOO_LONG',
  'INVALID_PASSWORD',
  'PASSWORD_TOO_LONG',
  'EMAIL_NOT_VERIFIED',
  'USER_NOT_FOUND',
  'CREDENTIAL_ACCOUNT_NOT_FOUND',
  'FAILED_TO_CREATE_SESSION',
]);

/** The single message returned for every rejected login (email or username). */
export const LOGIN_REJECTED_MESSAGE = 'Invalid login credentials.';

/**
 * The page each role lands on after logging in.
 *   USER     -> /users/{username}
 *   PROVIDER -> /providers/{providerid}   (placeholder page for now)
 *   ADMIN    -> /admin                    (placeholder page for now)
 * @param {{id: number|string, username: string, role: string}} user
 * @returns {string}
 */
export function landingPathFor(user) {
  switch (user.role) {
    case UserRole.ADMIN:
      return '/admin';
    case UserRole.PROVIDER:
      return `/providers/${encodeURIComponent(String(user.id))}`;
    default:
      return `/users/${encodeURIComponent(user.username)}`;
  }
}

/**
 * Logs a user in through Better Auth with email + password OR username + password, and creates a session.
 *
 * Accepted only for an existing, email-verified, non-banned account with the right password.
 * Every rejection throws the same 401 INVALID_CREDENTIALS error with LOGIN_REJECTED_MESSAGE.
 *
 * @param {{email?: string, username?: string, password: string}} credentials - validated input
 *   (exactly one of email/username)
 * @param {import('http').IncomingHttpHeaders} [headers] - incoming request headers
 * @returns {Promise<{user: {id: number, username: string, role: string}, setCookies: string[], redirectTo: string}>}
 *   `setCookies` are the session cookie headers to forward; `redirectTo` is the role's landing page.
 * @throws {AppError} 401 INVALID_CREDENTIALS
 */
export async function login({ email, username, password }, headers = {}) {
  const request = { headers: fromNodeHeaders(headers), returnHeaders: true };

  let result;
  try {
    result = email
      ? await auth.api.signInEmail({ ...request, body: { email: email.trim().toLowerCase(), password } })
      : await auth.api.signInUsername({ ...request, body: { username: username.trim(), password } });
  } catch (error) {
    if (error instanceof APIError && REJECTED_LOGIN_CODES.has(error.body?.code)) {
      throw new AppError(LOGIN_REJECTED_MESSAGE, 401, 'INVALID_CREDENTIALS');
    }
    throw error;
  }

  const { user } = result.response;
  return {
    user: { id: Number(user.id), username: user.username, role: user.role },
    setCookies: result.headers.getSetCookie(),
    redirectTo: landingPathFor(user),
  };
}

/**
 * Starts a password reset: emails a single-use reset link (valid 1 hour) if an account with this
 * email exists. Always resolves the same way, so it never reveals whether the email is registered
 * (Better Auth simulates the work for unknown emails to keep the timing similar).
 * @param {string} email - validated email
 * @param {import('http').IncomingHttpHeaders} [headers]
 * @returns {Promise<{email: string}>}
 */
export async function requestPasswordReset(email, headers = {}) {
  const normalizedEmail = email.trim().toLowerCase();
  await auth.api.requestPasswordReset({ body: { email: normalizedEmail }, headers: fromNodeHeaders(headers) });
  return { email: normalizedEmail };
}

/**
 * Checks that a password reset token exists and has not expired (lets a client show the
 * "choose a new password" form only for valid links). Does not consume the token.
 * @param {string} token
 * @returns {Promise<{tokenValid: true}>}
 * @throws {AppError} 400 INVALID_TOKEN
 */
export async function checkPasswordResetToken(token) {
  const context = await auth.$context;
  const verification = await context.internalAdapter.findVerificationValue(`reset-password:${token}`);
  if (!verification || new Date(verification.expiresAt) < new Date()) {
    throw new AppError('The password reset link is invalid or has expired.', 400, 'INVALID_TOKEN');
  }
  return { tokenValid: true };
}

/**
 * Completes a password reset with the token from the email. Afterwards:
 *   - the new password is stored (Argon2id), the token is consumed (single use);
 *   - ALL existing sessions of the account are revoked (whoever was logged in is logged out);
 *   - the email is marked verified (the reset proved control of the inbox).
 * @param {{token: string, newPassword: string}} data - validated input
 * @param {import('http').IncomingHttpHeaders} [headers]
 * @returns {Promise<{passwordReset: true}>}
 * @throws {AppError} 400 INVALID_TOKEN (unknown, used or expired token)
 */
export async function resetPassword({ token, newPassword }, headers = {}) {
  try {
    await auth.api.resetPassword({ body: { token, newPassword }, headers: fromNodeHeaders(headers) });
  } catch (error) {
    if (error instanceof APIError && ['INVALID_TOKEN', 'USER_NOT_FOUND'].includes(error.body?.code)) {
      throw new AppError('The password reset link is invalid or has expired.', 400, 'INVALID_TOKEN');
    }
    throw error;
  }
  return { passwordReset: true };
}

/**
 * Deletes accounts whose email is still unverified long after sign-up (default 24 hours),
 * freeing their email and username. Run periodically by server.js.
 * @param {{now?: Date, maxAgeMs?: number}} [options]
 * @returns {Promise<number>} how many accounts were deleted
 */
export async function purgeUnverifiedAccounts({ now = new Date(), maxAgeMs = AuthRules.UNVERIFIED_ACCOUNT_TTL_MS } = {}) {
  const context = await auth.$context;
  const unverified = await context.adapter.findMany({
    model: 'user',
    where: [{ field: 'emailVerified', value: false }],
  });
  const cutoff = now.getTime() - maxAgeMs;
  const expired = unverified.filter((user) => new Date(user.createdAt).getTime() < cutoff);
  for (const user of expired) {
    await context.internalAdapter.deleteUser(user.id);
  }
  return expired.length;
}

/**
 * Deletes auth records that can never be used again: expired rows of the verification table
 * (password-reset tokens; email-verification and email-change links are signed tokens that are not
 * stored) and expired sessions. Better Auth only deletes them when someone presents them, so without
 * this they pile up in memory. Run periodically by server.js.
 * @param {{now?: Date}} [options]
 * @returns {Promise<{verifications: number, sessions: number}>} how many rows were deleted
 */
export async function purgeExpiredAuthRecords({ now = new Date() } = {}) {
  const context = await auth.$context;
  const expired = [{ field: 'expiresAt', operator: 'lt', value: now }];
  const verifications = await context.adapter.deleteMany({ model: 'verification', where: expired });
  const sessions = await context.adapter.deleteMany({ model: 'session', where: expired });
  return { verifications, sessions };
}

/**
 * Logs the current session out: deletes it on the server and returns the cookie headers that
 * clear the session cookie in the browser. Safe to call without a session (still clears the cookie).
 * @param {import('http').IncomingHttpHeaders} [headers] - incoming request headers (session cookie)
 * @returns {Promise<{setCookies: string[]}>}
 */
export async function logout(headers = {}) {
  const result = await auth.api.signOut({ headers: fromNodeHeaders(headers), returnHeaders: true });
  return { setCookies: result.headers.getSetCookie() };
}

/** Better Auth error codes meaning the verification link is unusable. */
const INVALID_VERIFICATION_CODES = new Set(['INVALID_TOKEN', 'TOKEN_EXPIRED', 'USER_NOT_FOUND']);

/**
 * Registers a new user account with email + password + username and sends a verification email.
 *
 * To prevent user enumeration, an email that is already registered (and verified) gets the same
 * result (Better Auth returns a synthetic user and notifies the real owner by email instead).
 * The result therefore never includes the account id or any session/token.
 * An existing UNVERIFIED account with this email is replaced by the new sign-up (see
 * discardUnverifiedAccount), so nobody can pre-register someone else's email.
 *
 * @param {{username: string, email: string, password: string}} data - validated sign-up fields
 * @param {import('http').IncomingHttpHeaders} [headers] - incoming request headers (IP, user agent)
 * @returns {Promise<{username: string, email: string, emailVerified: false}>}
 * @throws {APIError} e.g. USERNAME_IS_ALREADY_TAKEN, INVALID_USERNAME, PASSWORD_TOO_SHORT (mapped by errorHandler)
 */
export async function signUp({ username, email, password }, headers = {}) {
  const { email: normalizedEmail } = await registerAccount({ username, email, password }, headers);
  return { username, email: normalizedEmail, emailVerified: false };
}

/**
 * Creates an account through Better Auth (the shared core of user and provider sign-up): replaces a
 * still-unverified account with the same email (discardUnverifiedAccount), creates the account with
 * role USER and sends the verification email.
 *
 * For an email that is already registered, Better Auth answers with a SYNTHETIC user that is never
 * stored (and emails the real owner instead), so callers can give the exact same response. This
 * function tells the two apart for the caller: `userId` is null when no account was created.
 * Never expose `userId` to the client.
 *
 * @param {{username: string, name?: string, email: string, password: string}} data - validated;
 *   `name` defaults to the username
 * @param {import('http').IncomingHttpHeaders} [headers]
 * @returns {Promise<{email: string, userId: number|null}>} the normalized email, and the new
 *   account's id (null when the email was already registered)
 * @throws {APIError} e.g. USERNAME_IS_ALREADY_TAKEN (mapped by errorHandler)
 */
export async function registerAccount({ username, name = username, email, password }, headers = {}) {
  const normalizedEmail = email.trim().toLowerCase();

  await discardUnverifiedAccount(normalizedEmail);
  const result = await auth.api.signUpEmail({
    body: { name, username, email: normalizedEmail, password },
    headers: fromNodeHeaders(headers),
  });

  const context = await auth.$context;
  const stored = await context.internalAdapter.findUserById(String(result.user.id));
  return { email: normalizedEmail, userId: stored ? Number(stored.id) : null };
}

/**
 * Sends a new verification email to an account whose email is not verified yet
 * (e.g. the original 1-hour link expired or the email was lost).
 *
 * To prevent user enumeration the result is always the same: Better Auth silently skips
 * unknown and already-verified emails and pads every response to a minimum duration,
 * so neither the response nor its timing reveals whether the email is registered.
 * Previously issued links stay valid until they expire.
 *
 * @param {string} email - validated email address
 * @param {import('http').IncomingHttpHeaders} [headers] - incoming request headers
 * @returns {Promise<{email: string}>}
 */
export async function resendVerificationEmail(email, headers = {}) {
  const normalizedEmail = email.trim().toLowerCase();

  await auth.api.sendVerificationEmail({
    body: { email: normalizedEmail },
    headers: fromNodeHeaders(headers),
  });

  return { email: normalizedEmail };
}

/**
 * Verifies a user's email address using the token from the verification link.
 * Verifying an already-verified email succeeds again (idempotent).
 * Does not sign the user in; login is a separate step.
 * Email-change tokens are refused here: they belong to GET /email-change (services/accountService.js).
 *
 * @param {string} token - token from GET /usersignup?token=...
 * @param {import('http').IncomingHttpHeaders} [headers]
 * @returns {Promise<{emailVerified: true}>}
 * @throws {AppError} 400 INVALID_TOKEN / TOKEN_EXPIRED when the link is invalid or expired
 */
export async function verifyEmail(token, headers = {}) {
  // Any token that changes an email (it names an `updateTo` address) is refused, whatever its type.
  if (readEmailTokenPayload(token)?.updateTo !== undefined) {
    throw new AppError('The verification link is invalid or has expired.', 400, 'INVALID_TOKEN');
  }
  try {
    await auth.api.verifyEmail({ query: { token }, headers: fromNodeHeaders(headers) });
  } catch (error) {
    if (error instanceof APIError && INVALID_VERIFICATION_CODES.has(error.body?.code)) {
      const code = error.body.code === 'TOKEN_EXPIRED' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN';
      throw new AppError('The verification link is invalid or has expired.', 400, code);
    }
    throw error;
  }

  return { emailVerified: true };
}
