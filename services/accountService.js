import { APIError } from 'better-auth/api';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from '../config/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { UserRole } from '../config/constants.js';
import { verifyPassword } from '../utils/password.js';
import { EmailTokenPurpose, emailTokenPurpose, readEmailTokenPayload } from '../utils/emailTokens.js';
import { events } from '../data/events.js';
import { getUserProfileById } from './usersService.js';
import { sendAccountDeletedNotice, sendPasswordChangedNotice } from './emailService.js';

/**
 * Account self-service for the logged-in user: account update (username, password, email),
 * account deletion and session management, plus the email-change link.
 *
 * Every Better Auth call here acts on the account of the CURRENT session, so the routes allow only
 * the account owner (requireSelf), never an admin acting on someone else's URL.
 * `actor` is always `req.user` ({ id, username, email, role }) and `headers` the incoming request
 * headers (they carry the session cookie).
 */

/** The single error for a wrong current password. */
const invalidPassword = () => new AppError('The current password is incorrect.', 403, 'INVALID_PASSWORD');

/**
 * Checks the current password of an account (Argon2id). Used before any change is applied, so a
 * request that changes several things never applies some of them and then fails.
 * @param {number} userId
 * @param {string} password
 * @throws {AppError} 403 INVALID_PASSWORD
 */
async function assertCurrentPassword(userId, password) {
  const context = await auth.$context;
  const account = await context.internalAdapter.findCredentialAccount(String(userId));
  if (!account?.password || !(await verifyPassword({ hash: account.password, password }))) {
    throw invalidPassword();
  }
}

/**
 * Updates the logged-in user's account. Any subset of the three changes may be requested:
 *
 *   newUsername - applied immediately (3-30 characters, unique, stored lowercase).
 *   newEmail    - NOT applied immediately: an approval link goes to the CURRENT address, then a
 *                 confirmation link to the new one (both open the frontend /email-change page, which sends POST /email-change). The response is the same
 *                 whether or not the new address is already registered.
 *   newPassword - applied immediately; every OTHER session is logged out, this one gets a new
 *                 session cookie, and a notice is emailed to the account.
 *
 * `currentPassword` is required for every change (username included) and is always checked.
 * All inputs and the password are checked before anything is applied. The changes are then applied
 * in a fixed order (username, email request, password last because it replaces the session).
 *
 * @param {{id: number, username: string, email: string, role: string}} actor
 * @param {{newUsername?: string, newEmail?: string, newPassword?: string, currentPassword?: string}} changes
 * @param {import('http').IncomingHttpHeaders} headers
 * @returns {Promise<{profile: Object, usernameChanged: boolean, emailChangeRequested: boolean,
 *   passwordChanged: boolean, setCookies: string[]}>}
 * @throws {AppError} 400 VALIDATION_ERROR / EMAIL_UNCHANGED / PASSWORD_UNCHANGED, 403 INVALID_PASSWORD
 * @throws {APIError} 400 USERNAME_IS_ALREADY_TAKEN (mapped by the error handler)
 */
export async function updateAccount(actor, { newUsername, newEmail, newPassword, currentPassword }, headers = {}) {
  const email = newEmail?.trim().toLowerCase();

  // Every change needs the current password, so a stolen session alone cannot rename, move or lock
  // the account. A wrong one is a 403 counted by passwordCheckLimiter.
  if (currentPassword === undefined) {
    throw new AppError('"current_password" is required to change the username, the email or the password.', 400, 'VALIDATION_ERROR');
  }
  if (email !== undefined && email === actor.email.toLowerCase()) {
    throw new AppError('The new email is the same as the current one.', 400, 'EMAIL_UNCHANGED');
  }
  if (newPassword !== undefined && newPassword === currentPassword) {
    throw new AppError('The new password must be different from the current one.', 400, 'PASSWORD_UNCHANGED');
  }
  if (currentPassword !== undefined) {
    await assertCurrentPassword(actor.id, currentPassword);
  }

  const requestHeaders = fromNodeHeaders(headers);
  const setCookies = [];

  if (newUsername !== undefined) {
    const result = await auth.api.updateUser({
      body: { username: newUsername, displayUsername: newUsername, name: newUsername },
      headers: requestHeaders,
      returnHeaders: true,
    });
    setCookies.push(...result.headers.getSetCookie());
  }

  if (email !== undefined) {
    await auth.api.changeEmail({ body: { newEmail: email }, headers: requestHeaders });
  }

  if (newPassword !== undefined) {
    const result = await auth.api.changePassword({
      body: { currentPassword, newPassword, revokeOtherSessions: true },
      headers: requestHeaders,
      returnHeaders: true,
    });
    setCookies.push(...result.headers.getSetCookie());
  }

  const profile = getUserProfileById(actor.id);
  if (newPassword !== undefined) {
    void sendPasswordChangedNotice({ to: profile.email, username: profile.username });
  }

  return {
    profile,
    usernameChanged: newUsername !== undefined,
    emailChangeRequested: email !== undefined,
    passwordChanged: newPassword !== undefined,
    setCookies,
  };
}

/** Better Auth error codes meaning an email-change link is unusable. */
const INVALID_EMAIL_CHANGE_CODES = new Set(['INVALID_TOKEN', 'TOKEN_EXPIRED', 'USER_NOT_FOUND']);

/**
 * Handles both email-change steps (POST /email-change { token }, sent by the frontend /email-change page):
 *   - approval link (sent to the CURRENT address): sends the confirmation link to the new address;
 *   - confirmation link (sent to the NEW address): replaces the email. The account stays verified.
 * Works without a session (the link may be opened on another device). If the browser is logged in
 * to a DIFFERENT account, the link is refused.
 * @param {string} token
 * @param {import('http').IncomingHttpHeaders} [headers]
 * @returns {Promise<{step: 'approved'|'changed', newEmail: string, setCookies: string[]}>}
 * @throws {AppError} 400 INVALID_TOKEN / TOKEN_EXPIRED, 403 WRONG_ACCOUNT
 * @throws {APIError} 409 EMAIL_UNAVAILABLE (the address was registered meanwhile; config/auth.js)
 */
export async function confirmEmailChange(token, headers = {}) {
  const purpose = emailTokenPurpose(token);
  if (purpose !== EmailTokenPurpose.EMAIL_CHANGE_CONFIRMATION && purpose !== EmailTokenPurpose.EMAIL_CHANGE_VERIFICATION) {
    throw new AppError('The email change link is invalid or has expired.', 400, 'INVALID_TOKEN');
  }

  let result;
  try {
    result = await auth.api.verifyEmail({ query: { token }, headers: fromNodeHeaders(headers), returnHeaders: true });
  } catch (error) {
    if (error instanceof APIError && INVALID_EMAIL_CHANGE_CODES.has(error.body?.code)) {
      const code = error.body.code === 'TOKEN_EXPIRED' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN';
      throw new AppError('The email change link is invalid or has expired.', 400, code);
    }
    if (error instanceof APIError && error.body?.code === 'INVALID_USER') {
      throw new AppError(
        'This link belongs to another account than the one logged in here. Log out and open the link again.',
        403,
        'WRONG_ACCOUNT',
      );
    }
    throw error;
  }

  return {
    step: purpose === EmailTokenPurpose.EMAIL_CHANGE_CONFIRMATION ? 'approved' : 'changed',
    newEmail: readEmailTokenPayload(token).updateTo,
    setCookies: result.headers.getSetCookie(),
  };
}

/**
 * Permanently deletes the logged-in user's account after checking the password: the Better Auth
 * user, its credentials and ALL its sessions (logged out everywhere), the profile in data/users.js
 * and (through the user-delete hook, releaseUserActivity) the user's reservations and interests, so
 * the held seats go back on sale. Payments and ratings stay as records of past activity (user ids
 * are never reused). A notice is emailed to the former address.
 *
 * Refused (409) while the account still owns events (a provider must delete them first through the
 * event deletion flow), and for the last admin account.
 *
 * @param {{id: number, username: string, email: string, role: string}} actor
 * @param {string} currentPassword
 * @param {import('http').IncomingHttpHeaders} headers
 * @returns {Promise<{setCookies: string[]}>} cookie headers that clear the session cookie
 * @throws {AppError} 409 ACCOUNT_HAS_EVENTS / LAST_ADMIN, 403 INVALID_PASSWORD
 */
export async function deleteAccount(actor, currentPassword, headers = {}) {
  if (events.some((event) => event.providerId === actor.id)) {
    throw new AppError(
      'Delete your events before deleting your account (a published event needs an approved deletion request).',
      409,
      'ACCOUNT_HAS_EVENTS',
    );
  }
  if (actor.role === UserRole.ADMIN) {
    const context = await auth.$context;
    const admins = await context.adapter.findMany({ model: 'user', where: [{ field: 'role', value: UserRole.ADMIN }] });
    if (admins.filter((admin) => !admin.isBanned).length <= 1) {
      throw new AppError('The last admin account cannot be deleted.', 409, 'LAST_ADMIN');
    }
  }

  const profile = getUserProfileById(actor.id);
  let result;
  try {
    result = await auth.api.deleteUser({
      body: { password: currentPassword },
      headers: fromNodeHeaders(headers),
      returnHeaders: true,
    });
  } catch (error) {
    if (error instanceof APIError && ['INVALID_PASSWORD', 'CREDENTIAL_ACCOUNT_NOT_FOUND'].includes(error.body?.code)) {
      throw invalidPassword();
    }
    throw error;
  }

  // Reservations and interests are released by the user-delete hook in config/auth.js.
  void sendAccountDeletedNotice({ to: profile.email, username: profile.username });

  return { setCookies: result.headers.getSetCookie() };
}

/**
 * Public view of a session: never includes the session token (it is the login credential).
 * @param {Object} session - Better Auth session row
 * @param {string} currentSessionId
 */
function toSessionView(session, currentSessionId) {
  return {
    id: session.id,
    current: session.id === currentSessionId,
    createdAt: new Date(session.createdAt).toISOString(),
    lastActiveAt: new Date(session.updatedAt).toISOString(),
    expiresAt: new Date(session.expiresAt).toISOString(),
    ipAddress: session.ipAddress ?? null,
    userAgent: session.userAgent ?? null,
  };
}

/**
 * The user's active (not expired) sessions, most recently active first.
 * @param {number} userId
 * @returns {Promise<Object[]>} raw Better Auth session rows
 */
async function activeSessions(userId) {
  const context = await auth.$context;
  const now = Date.now();
  const sessions = await context.internalAdapter.listSessions(String(userId));
  return sessions
    .filter((session) => new Date(session.expiresAt).getTime() > now)
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
}

/**
 * Lists the logged-in user's active sessions (devices), marking the current one.
 * @param {{id: number}} actor
 * @param {string} currentSessionId - req.session.id
 * @returns {Promise<Array<{id: string, current: boolean, createdAt: string, lastActiveAt: string,
 *   expiresAt: string, ipAddress: string|null, userAgent: string|null}>>}
 */
export async function listSessions(actor, currentSessionId) {
  return (await activeSessions(actor.id)).map((session) => toSessionView(session, currentSessionId));
}

/**
 * Logs out one other device of the logged-in user.
 * @param {{id: number}} actor
 * @param {string} currentSessionId - req.session.id
 * @param {string} sessionId - id from listSessions
 * @returns {Promise<{revoked: 1}>}
 * @throws {AppError} 404 SESSION_NOT_FOUND (unknown, expired or another user's session),
 *   400 CURRENT_SESSION (use POST /logout for this device)
 */
export async function revokeSession(actor, currentSessionId, sessionId) {
  const session = (await activeSessions(actor.id)).find((s) => s.id === sessionId);
  if (!session) {
    throw new AppError('Session not found.', 404, 'SESSION_NOT_FOUND');
  }
  if (session.id === currentSessionId) {
    throw new AppError('This is the current session. Use POST /logout to log out of this device.', 400, 'CURRENT_SESSION');
  }
  const context = await auth.$context;
  await context.internalAdapter.deleteSession(session.token);
  return { revoked: 1 };
}

/**
 * Logs out every device of the logged-in user except the current one.
 * @param {{id: number}} actor
 * @param {string} currentSessionId - req.session.id
 * @returns {Promise<{revoked: number}>} how many sessions were ended
 */
export async function revokeOtherSessions(actor, currentSessionId) {
  const others = (await activeSessions(actor.id)).filter((session) => session.id !== currentSessionId);
  const context = await auth.$context;
  for (const session of others) {
    await context.internalAdapter.deleteSession(session.token);
  }
  return { revoked: others.length };
}
