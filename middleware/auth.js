import { fromNodeHeaders } from 'better-auth/node';
import { auth as betterAuth } from '../config/auth.js';
import { AppError } from './errorHandler.js';
import { UserRole } from '../config/constants.js';

/**
 * @typedef {Object} AuthenticatedUser
 * @property {number} id - numeric user id (same as data/users.js)
 * @property {string} username
 * @property {string} email
 * @property {string} role - one of UserRole
 */

/**
 * Authentication middleware. Reads the Better Auth session from the request (session cookie)
 * and rejects the request when there is none, it is invalid/expired, or the account is banned.
 * On success it attaches `req.user` (AuthenticatedUser) and `req.session` for later handlers.
 *
 * Responds through the error handler with:
 *   401 UNAUTHORIZED   - no valid session
 *   403 ACCOUNT_BANNED - the account is banned
 *
 * Every response of a protected route (success or rejection) is marked `Cache-Control: no-store`,
 * so private data (profiles, admin lists, provider contact details...) is never stored by browsers,
 * proxies or CDNs.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export async function requireAuth(req, res, next) {
  res.set('Cache-Control', 'no-store');
  try {
    const result = await betterAuth.api.getSession({ headers: fromNodeHeaders(req.headers) });

    if (!result) {
      return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    }
    if (result.user.isBanned) {
      return next(new AppError('This account has been banned.', 403, 'ACCOUNT_BANNED'));
    }

    req.user = {
      id: Number(result.user.id),
      username: result.user.username,
      email: result.user.email,
      role: result.user.role,
    };
    req.session = result.session;
    return next();
  } catch (error) {
    return next(error);
  }
}

/**
 * Optional authentication for public routes whose answer depends on who is asking
 * (e.g. an event's owner may see its own unpublished event). Attaches `req.user` when the request
 * carries a valid, non-banned session; otherwise continues as a guest. Never rejects the request.
 * Responses of such routes vary by session, so `Vary: Cookie` is added for caches.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export async function optionalAuth(req, res, next) {
  res.vary('Cookie');
  try {
    const result = await betterAuth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (result && !result.user.isBanned) {
      req.user = {
        id: Number(result.user.id),
        username: result.user.username,
        email: result.user.email,
        role: result.user.role,
      };
      req.session = result.session;
    }
  } catch {
    // An unreadable session is treated as a guest.
  }
  return next();
}

/**
 * Ownership middleware factory. Allows the request only when the route parameter identifies the
 * authenticated user's own account (e.g. a provider acting on /providers/:providerid/...,
 * or a user opening /users/:username). Admins are always allowed. Must be placed after `requireAuth`.
 *
 * Responds through the error handler with:
 *   401 UNAUTHORIZED - no authenticated user
 *   403 FORBIDDEN    - the route belongs to another account
 *
 * @example router.post('/providers/:providerid/...', requireAuth, requireRole(UserRole.PROVIDER, UserRole.ADMIN), requireSelfOrAdmin('providerid'), handler)
 * @example router.get('/users/:username', requireAuth, requireSelfOrAdmin('username', { field: 'username' }), handler)
 * @param {string} paramName - route parameter identifying the owner
 * @param {{field?: 'id'|'username'}} [options] - which req.user field the parameter holds (default 'id';
 *   usernames are compared case-insensitively)
 * @returns {import('express').RequestHandler}
 */
export function requireSelfOrAdmin(paramName, { field = 'id' } = {}) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    }
    const own = String(req.user[field] ?? '');
    const requested = String(req.params[paramName] ?? '');
    const isOwner = field === 'username' ? own.toLowerCase() === requested.toLowerCase() : own === requested;

    if (req.user.role === UserRole.ADMIN || (own !== '' && isOwner)) {
      return next();
    }
    return next(new AppError('You can only act on your own account.', 403, 'FORBIDDEN'));
  };
}

/**
 * Terminal handler for a path that only supports some HTTP methods: responds 405 with an Allow header.
 * @param {...string} allowedMethods - e.g. 'GET', 'HEAD'
 * @returns {import('express').RequestHandler}
 */
export function methodNotAllowed(...allowedMethods) {
  return (req, res, next) => {
    res.set('Allow', allowedMethods.join(', '));
    next(new AppError(`Method ${req.method} is not allowed on this URL.`, 405, 'METHOD_NOT_ALLOWED'));
  };
}

/**
 * Authorization middleware factory. Allows the request only when the authenticated user has
 * one of the given roles. Must be placed after `requireAuth`.
 *
 * Responds through the error handler with:
 *   401 UNAUTHORIZED - requireAuth did not run / no authenticated user
 *   403 FORBIDDEN    - the user's role is not allowed
 *
 * @example router.get('/events/pending', requireAuth, requireRole(UserRole.ADMIN), handler)
 * @param {...string} allowedRoles - values of UserRole
 * @returns {import('express').RequestHandler}
 */
export function requireRole(...allowedRoles) {
  if (allowedRoles.length === 0) {
    throw new Error('requireRole() needs at least one role.');
  }
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError('You do not have permission to perform this action.', 403, 'FORBIDDEN'));
    }
    return next();
  };
}
