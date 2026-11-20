import { auth } from '../config/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { UserRole } from '../config/constants.js';
import { sendAccountBannedNotice, sendAccountUnbannedNotice } from './emailService.js';

/**
 * Account moderation for admins: the account list and ban / unban.
 *
 * The Better Auth store is the single source of truth for an account's ban status: login and
 * every protected route read it from there. This is the ONLY place that changes it. The change is
 * mirrored into data/users.js automatically by the user-update hook in config/auth.js.
 */

/**
 * Admin view of an account (the Swagger UserAccount shape plus verification and creation date).
 * @param {Object} user - Better Auth user row
 */
function toAccountView(user) {
  return {
    id: Number(user.id),
    username: user.username,
    email: user.email,
    role: user.role,
    isBanned: Boolean(user.isBanned),
    emailVerified: Boolean(user.emailVerified),
    createdAt: new Date(user.createdAt).toISOString(),
  };
}

/**
 * Lists every account, read from the Better Auth store (the source of truth), sorted by id.
 * All filters are optional and combined with AND.
 * @param {{role?: string, isBanned?: boolean, search?: string}} [filters]
 *   search: case-insensitive substring of the username or the email
 * @returns {Promise<ReturnType<typeof toAccountView>[]>}
 */
export async function listUsers({ role, isBanned, search } = {}) {
  const context = await auth.$context;
  const needle = search?.trim().toLowerCase();
  const users = await context.adapter.findMany({ model: 'user' });
  return users
    .filter((user) => role === undefined || user.role === role)
    .filter((user) => isBanned === undefined || Boolean(user.isBanned) === isBanned)
    .filter((user) => !needle || user.username?.toLowerCase().includes(needle) || user.email.toLowerCase().includes(needle))
    .map(toAccountView)
    .sort((a, b) => a.id - b.id);
}

/**
 * Bans or unbans an account.
 *
 * Banning also revokes every session of the account immediately, so a banned user is logged out
 * everywhere (and can no longer log in: config/auth.js refuses sessions for banned accounts).
 * Unbanning does not create a session; the user simply logs in again.
 * The user is emailed when the status actually changes. Setting the current status again changes
 * nothing (`changed: false`, no email).
 * Admin accounts can never be banned, so no admin can lock the others out.
 *
 * @param {number} userId - account to moderate
 * @param {boolean} isBanned - true to ban, false to unban
 * @param {{id: number}} admin - the admin performing the action (req.user)
 * @returns {Promise<{id: number, username: string, isBanned: boolean, sessionsRevoked: boolean, changed: boolean}>}
 * @throws {AppError} 404 NOT_FOUND unknown account; 403 FORBIDDEN when an admin tries to ban themselves;
 *   403 CANNOT_BAN_ADMIN for any other admin account
 */
export async function setUserBanStatus(userId, isBanned, admin) {
  if (typeof isBanned !== 'boolean') {
    throw new AppError('isBanned must be true or false.', 400, 'VALIDATION_ERROR');
  }
  if (isBanned && admin?.id === userId) {
    throw new AppError('You cannot ban your own account.', 403, 'FORBIDDEN');
  }

  const context = await auth.$context;
  const id = String(userId);
  const account = await context.internalAdapter.findUserById(id);
  if (!account) {
    throw new AppError(`User ${userId} not found.`, 404, 'NOT_FOUND');
  }

  if (isBanned && account.role === UserRole.ADMIN) {
    throw new AppError('Admin accounts cannot be banned.', 403, 'CANNOT_BAN_ADMIN');
  }
  if (Boolean(account.isBanned) === isBanned) {
    return { id: Number(account.id), username: account.username, isBanned, sessionsRevoked: false, changed: false };
  }

  const updated = await context.internalAdapter.updateUser(id, { isBanned });
  if (isBanned) {
    await context.internalAdapter.deleteUserSessions(id);
  }
  const notice = { to: updated.email, username: updated.displayUsername ?? updated.username };
  void (isBanned ? sendAccountBannedNotice(notice) : sendAccountUnbannedNotice(notice));

  return { id: Number(updated.id), username: updated.username, isBanned: updated.isBanned, sessionsRevoked: isBanned, changed: true };
}
