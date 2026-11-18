import { users } from '../data/users.js';
import { AppError } from '../middleware/errorHandler.js';

/**
 * Returns the private profile of a user by username (case-insensitive), for the user's own page.
 * Never includes credentials; provider-only fields are included when present.
 * @param {string} username
 * @returns {{id: number, username: string, email: string, role: string, organization?: string, phone?: string, area?: string}}
 * @throws {AppError} 404 NOT_FOUND
 */
export function getUserProfile(username) {
  const user = users.find((u) => u.username.toLowerCase() === username.toLowerCase());
  if (!user) {
    throw new AppError(`User ${username} not found.`, 404, 'NOT_FOUND');
  }
  return toProfile(user);
}

/**
 * Returns the private profile of a user by numeric id (e.g. a provider's landing page).
 * @param {number} userId
 * @returns {ReturnType<typeof getUserProfile>}
 * @throws {AppError} 404 NOT_FOUND
 */
export function getUserProfileById(userId) {
  const user = users.find((u) => u.id === userId);
  if (!user) {
    throw new AppError(`User ${userId} not found.`, 404, 'NOT_FOUND');
  }
  return toProfile(user);
}

/**
 * Public-safe projection of a user record (no credentials, no ban flag).
 * @param {import('../data/users.js').User} user
 */
function toProfile(user) {
  const { id, email, role, organization, phone, area } = user;
  return {
    id,
    username: user.username,
    email,
    role,
    ...(organization !== undefined && { organization }),
    ...(phone !== undefined && { phone }),
    ...(area !== undefined && { area }),
  };
}

/**
 * Adds the application profile of a newly registered account to the users collection,
 * so the rest of the app (events, reservations, admin moderation...) can reference it
 * by its numeric id exactly like the existing mock users.
 * Called by Better Auth's user-create database hook (config/auth.js).
 * @param {{id: number, username: string, email: string, role: string, isBanned: boolean}} profile
 * @returns {import('../data/users.js').User} the stored profile
 */
export function createUserProfile({ id, username, email, role, isBanned }) {
  const profile = { id, username, email, role, isBanned };
  users.push(profile);
  return profile;
}

/**
 * Mirrors account changes from the Better Auth store (the single source of truth for username,
 * email, role and ban status) into the application profile. Called by Better Auth's user-update
 * database hook (config/auth.js); never change these fields in data/users.js directly.
 * @param {{id: number, username?: string, email?: string, role?: string, isBanned?: boolean}} account
 */
export function syncUserProfile({ id, username, email, role, isBanned }) {
  const profile = users.find((u) => u.id === id);
  if (!profile) return;
  if (username !== undefined) profile.username = username;
  if (email !== undefined) profile.email = email;
  if (role !== undefined) profile.role = role;
  if (isBanned !== undefined) profile.isBanned = isBanned;
}

/**
 * Stores the provider-only profile fields (organization, phone, area) when a provider registration
 * is approved (services/providerRegistrationService.js). These fields live only in the application
 * profile, never in the Better Auth store, so they are written here directly. The role itself is
 * changed in the Better Auth store and mirrored by syncUserProfile.
 * @param {number} id
 * @param {{organization: string, phone: string, area: string}} details
 * @throws {AppError} 404 NOT_FOUND when the profile does not exist
 */
export function setProviderDetails(id, { organization, phone, area }) {
  const profile = users.find((u) => u.id === id);
  if (!profile) {
    throw new AppError(`User ${id} not found.`, 404, 'NOT_FOUND');
  }
  Object.assign(profile, { organization, phone, area });
}

/**
 * Removes a user's application profile (e.g. an unverified account that was deleted).
 * Called by Better Auth's user-delete database hook (config/auth.js). No-op if absent.
 * @param {number} id
 */
export function deleteUserProfile(id) {
  const index = users.findIndex((u) => u.id === id);
  if (index !== -1) users.splice(index, 1);
}
