import { auth } from '../config/auth.js';
import { AppError } from '../middleware/errorHandler.js';

/**
 * Account moderation (ban / unban).
 *
 * The Better Auth store is the single source of truth for an account's ban status: login and
 * every protected route read it from there. This is the ONLY place that changes it. The change is
 * mirrored into data/users.js automatically by the user-update hook in config/auth.js.
 */

/**
 * Bans or unbans an account.
 *
 * Banning also revokes every session of the account immediately, so a banned user is logged out
 * everywhere (and can no longer log in: config/auth.js refuses sessions for banned accounts).
 * Unbanning does not create a session; the user simply logs in again.
 *
 * @param {number} userId - account to moderate
 * @param {boolean} isBanned - true to ban, false to unban
 * @param {{id: number}} admin - the admin performing the action (req.user)
 * @returns {Promise<{id: number, username: string, isBanned: boolean, sessionsRevoked: boolean}>}
 * @throws {AppError} 404 NOT_FOUND unknown account; 403 FORBIDDEN when an admin tries to ban themselves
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

  const updated = await context.internalAdapter.updateUser(id, { isBanned });
  if (isBanned) {
    await context.internalAdapter.deleteUserSessions(id);
  }

  return { id: Number(updated.id), username: updated.username, isBanned: updated.isBanned, sessionsRevoked: isBanned };
}
