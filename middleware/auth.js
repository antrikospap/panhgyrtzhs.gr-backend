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
 * Reads the Better Auth session of the request and forwards to the browser every cookie Better Auth
 * sets while doing so:
 *   - a sliding-session refresh: once a session is older than `session.updateAge` (1 day), Better
 *     Auth extends it on the server AND re-issues the cookie with a new Max-Age. Without forwarding
 *     it, the browser cookie would still expire 7 days after login, logging active users out;
 *   - the removal of a stale cookie (expired or revoked session), so the browser stops sending it.
 * A response that sets a cookie is marked `Cache-Control: no-store`, so no cache ever stores or
 * replays it for another user.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @returns {Promise<{user: Object, session: Object}|null>} the session, or null when there is none
 */
async function readSession(req, res) {
  const { headers, response } = await betterAuth.api.getSession({
    headers: fromNodeHeaders(req.headers),
    returnHeaders: true,
  });
  const setCookies = headers.getSetCookie();
  if (setCookies.length) {
    for (const cookie of setCookies) res.append('Set-Cookie', cookie);
    res.set('Cache-Control', 'no-store');
  }
  return response;
}

/**
 * Authentication middleware. Reads the Better Auth session from the request (session cookie)
 * and rejects the request when there is none, it is invalid/expired, or the account is banned.
 * On success it attaches `req.user` (AuthenticatedUser) and `req.session` for later handlers.
 * Refreshed or cleared session cookies are forwarded to the browser (see readSession).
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
    const result = await readSession(req, res);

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
 * Responses of such routes vary by session, so `Vary: Cookie` is added for caches. Refreshed or
 * cleared session cookies are forwarded too, and such a response is marked no-store (see readSession);
 * guests without a session cookie get no Set-Cookie, so their responses stay cacheable.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export async function optionalAuth(req, res, next) {
  res.vary('Cookie');
  try {
    const result = await readSession(req, res);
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
 * Owner-only middleware: allows the request only when the route parameter identifies the
 * authenticated user's own account. Unlike requireSelfOrAdmin, admins are NOT exempt.
 *   - field 'username' (default): `:username` must be the user's username (case-insensitive). Use it
 *     for account self-service (password, email, username, deletion, sessions): those Better Auth
 *     operations always act on the account of the CURRENT session, so letting an admin through on
 *     someone else's URL would change the admin's own account instead.
 *   - field 'id': the parameter must be the user's numeric id (e.g. `/users/:userid/my-events`).
 * Must be placed after `requireAuth`.
 *
 * Responds through the error handler with:
 *   401 UNAUTHORIZED - no authenticated user
 *   403 FORBIDDEN    - the URL belongs to another account (admins included)
 *
 * @example router.all('/users/:username/sessions', requireAuth, requireSelf())
 * @example router.all('/users/:userid(\\d+)/my-events', requireAuth, requireSelf('userid', { field: 'id' }))
 * @param {string} [paramName='username']
 * @param {{field?: 'username'|'id'}} [options] - which req.user field the parameter holds
 * @returns {import('express').RequestHandler}
 */
export function requireSelf(paramName = 'username', { field = 'username' } = {}) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    }
    const requested = String(req.params[paramName] ?? '').toLowerCase();
    const own = String(req.user[field] ?? '').toLowerCase();
    if (requested !== '' && requested === own) {
      return next();
    }
    return next(new AppError('You can only manage your own account.', 403, 'FORBIDDEN'));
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
