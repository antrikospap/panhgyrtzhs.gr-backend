import { users } from './users.js';
import { usersCred } from './users_cred.js';
import { mockSessions } from './mockSessions.js';

/**
 * In-memory tables backing Better Auth's memory adapter (config/auth.js).
 * Mock data only: everything lives in memory and is lost when the server restarts.
 *
 * Seeded at startup from the mock users (data/users.js), their Argon2id credentials
 * (data/users_cred.js), and pre-seeded device sessions (data/mockSessions.js).
 * Better Auth stores ids as strings; the numeric mock ids are kept as their string form ("1", "2", ...).
 */

const SEEDED_AT = new Date();
const SESSION_EXPIRES_AT = new Date(SEEDED_AT.getTime() + 7 * 24 * 60 * 60 * 1000);

/**
 * @param {import('./users.js').User} user
 * @returns {Object} Better Auth `user` row
 */
function toAuthUser(user) {
  return {
    id: String(user.id),
    name: user.username,
    email: user.email.trim().toLowerCase(),
    emailVerified: true,
    image: null,
    username: user.username.toLowerCase(),
    displayUsername: user.username,
    role: user.role,
    isBanned: user.isBanned,
    createdAt: SEEDED_AT,
    updatedAt: SEEDED_AT,
  };
}

/**
 * @param {import('./users_cred.js').UserCredential} cred
 * @returns {Object} Better Auth `account` row for email/password ("credential") sign-in
 */
function toCredentialAccount(cred) {
  return {
    id: `credential-${cred.id}`,
    userId: String(cred.id),
    accountId: String(cred.id),
    providerId: 'credential',
    password: cred.passwordHash,
    createdAt: SEEDED_AT,
    updatedAt: SEEDED_AT,
  };
}

/**
 * @param {import('./mockSessions.js').MockSession} session
 * @returns {Object} Better Auth `session` row
 */
function toAuthSession(session) {
  return {
    id: session.id,
    userId: session.userId,
    token: session.token,
    expiresAt: SESSION_EXPIRES_AT,
    ipAddress: session.ipAddress,
    userAgent: session.userAgent,
    createdAt: SEEDED_AT,
    updatedAt: SEEDED_AT,
  };
}

/** Better Auth tables: user, account, session, verification. */
export const authDb = {
  user: users.map(toAuthUser),
  account: usersCred.map(toCredentialAccount),
  session: mockSessions.map(toAuthSession),
  verification: [],
};

let lastUserId = Math.max(0, ...users.map((u) => u.id));

/**
 * Returns the next sequential numeric user id (as a string, the form Better Auth stores).
 * A monotonic counter, so concurrent sign-ups can never receive the same id.
 * @returns {string}
 */
export function nextUserId() {
  lastUserId += 1;
  return String(lastUserId);
}
