import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import { errorResponse } from '../utils/responses.js';
import { AppError } from './errorHandler.js';
import { apiOrigin } from '../config/auth.js';
import { trustedOrigins } from '../config/origins.js';

const FIFTEEN_MINUTES = 15 * 60 * 1000;

/**
 * Reads a positive integer from an environment variable, falling back to a default.
 * @param {string} name - environment variable name
 * @param {number} fallback - value used when the variable is missing or invalid
 * @returns {number}
 */
function envInt(name, fallback) {
  const value = Number.parseInt(process.env[name], 10);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/**
 * Builds the 429 handler so rate-limited requests use the standard response shape.
 * @param {string} message - human-readable message returned to the client
 */
function rateLimitHandler(message) {
  return (req, res, next, options) => {
    res.status(options.statusCode).json(errorResponse('TOO_MANY_REQUESTS', message));
  };
}

/**
 * Sets security-related HTTP headers (CSP, HSTS, frame protection, no X-Powered-By, ...).
 * The CSP `upgrade-insecure-requests` directive is only sent when the API itself is served over
 * https: on a local http server it makes the browser rewrite same-origin redirects (e.g. the 303
 * after POST /login) to https://localhost, which does not exist.
 */
export const securityHeaders = helmet({
  contentSecurityPolicy: {
    directives: {
      upgradeInsecureRequests: new URL(apiOrigin).protocol === 'https:' ? [] : null,
    },
  },
});

/**
 * Gzip-compresses response bodies. Clients can opt out with the `x-no-compression` header.
 */
export const compressResponses = compression({
  filter: (req, res) => (req.headers['x-no-compression'] ? false : compression.filter(req, res)),
});

/**
 * Builds a per-IP flood limiter over RATE_LIMIT_WINDOW_MS (default 15 minutes) with its own counter.
 * The defaults are far above what a person browsing produces; they only stop automated floods.
 * @param {string} envName - environment variable holding the limit
 * @param {number} fallback - default limit
 */
function floodLimit(envName, fallback) {
  return rateLimit({
    windowMs: envInt('RATE_LIMIT_WINDOW_MS', FIFTEEN_MINUTES),
    limit: envInt(envName, fallback),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: rateLimitHandler('Too many requests, please try again later.'),
  });
}

/**
 * Global API rate limiter: limits each client IP to RATE_LIMIT_MAX requests per RATE_LIMIT_WINDOW_MS.
 */
export const apiLimiter = floodLimit('RATE_LIMIT_MAX', 1000);

/**
 * Rate limiter for the static event images (IMAGE_RATE_LIMIT_MAX). Counted separately, so a page full
 * of pictures never uses up the API budget.
 */
export const imageLimiter = floodLimit('IMAGE_RATE_LIMIT_MAX', 2000);

/**
 * Rate limiters for the authentication routes.
 *
 * Each auth action has its OWN counter, so using one feature never uses up another: a few sign-up
 * attempts cannot block a later login, and nobody can be stopped from logging out. All of them share
 * the window AUTH_RATE_LIMIT_WINDOW_MS (default 15 minutes). Each limit can be changed with the
 * environment variable named below.
 *
 *   loginLimiter            LOGIN_RATE_LIMIT_MAX (10)          FAILED logins per IP
 *   loginAccountLimiter     LOGIN_ACCOUNT_RATE_LIMIT_MAX (5)   FAILED logins per account identifier
 *   signupLimiter           SIGNUP_RATE_LIMIT_MAX (5)          sign-ups per IP
 *   emailRequestLimiter     EMAIL_RATE_LIMIT_MAX (5)           email-sending requests per IP
 *   emailRecipientLimiter   EMAIL_RECIPIENT_RATE_LIMIT_MAX (3) email-sending requests per target address
 *   tokenLimiter            TOKEN_RATE_LIMIT_MAX (20)          link checks / reset confirmations per IP
 *   passwordCheckLimiter    ACCOUNT_PASSWORD_RATE_LIMIT_MAX (5) WRONG current passwords per logged-in user
 *   emailChangeLimiter      EMAIL_CHANGE_RATE_LIMIT_MAX (3)    ACCEPTED email change requests per logged-in user
 *
 * Logout has no auth limiter (only apiLimiter): ending a session must always be possible.
 * The per-account and per-recipient limiters count every identifier the same way, whether or not an
 * account exists, so a 429 never reveals which emails or usernames are registered.
 */
const AUTH_WINDOW_MS = envInt('AUTH_RATE_LIMIT_WINDOW_MS', FIFTEEN_MINUTES);

/**
 * Builds one auth limiter with the shared window and the standard 429 response.
 * @param {Object} options
 * @param {string} options.envName - environment variable holding the limit
 * @param {number} options.fallback - default limit
 * @param {string} options.message - message returned with the 429
 * @param {(req: import('express').Request) => string} [options.keyGenerator] - defaults to the client IP
 * @param {boolean} [options.skipSuccessfulRequests] - only count responses with status >= 400
 * @param {boolean} [options.skipFailedRequests] - only count responses with status < 400
 * @param {(req: import('express').Request, res: import('express').Response) => boolean} [options.requestWasSuccessful]
 *   - what counts as "successful" for the two skip options (default: status < 400)
 * @param {(req: import('express').Request) => boolean} [options.skip] - requests that are not counted
 * @returns {import('express').RequestHandler}
 */
function authRateLimit({
  envName,
  fallback,
  message,
  keyGenerator,
  skipSuccessfulRequests = false,
  skipFailedRequests = false,
  requestWasSuccessful,
  skip,
}) {
  return rateLimit({
    windowMs: AUTH_WINDOW_MS,
    limit: envInt(envName, fallback),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests,
    skipFailedRequests,
    ...(keyGenerator && { keyGenerator }),
    ...(skip && { skip }),
    ...(requestWasSuccessful && { requestWasSuccessful }),
    handler: rateLimitHandler(message),
  });
}

/**
 * Normalizes an identifier from the request body for use as a limiter key
 * (trimmed and lowercase, so "Giannis@X.gr " and "giannis@x.gr" share one counter).
 * @param {unknown} value
 * @returns {string}
 */
function normalizedKey(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

const LOGIN_MESSAGE = 'Too many failed login attempts, please try again later.';
const EMAIL_MESSAGE = 'Too many email requests, please try again later.';

/** Failed logins per IP. Successful logins (303) are not counted. */
export const loginLimiter = authRateLimit({
  envName: 'LOGIN_RATE_LIMIT_MAX',
  fallback: 10,
  message: LOGIN_MESSAGE,
  skipSuccessfulRequests: true,
});

/**
 * Failed logins per account identifier (the email or username sent), from any IP: stops password
 * guessing on one account spread over many IPs. Successful logins are not counted.
 * Place AFTER the body validation, so the identifier is a valid string.
 */
export const loginAccountLimiter = authRateLimit({
  envName: 'LOGIN_ACCOUNT_RATE_LIMIT_MAX',
  fallback: 5,
  message: LOGIN_MESSAGE,
  skipSuccessfulRequests: true,
  keyGenerator: (req) =>
    req.body.email !== undefined
      ? `email:${normalizedKey(req.body.email)}`
      : `username:${normalizedKey(req.body.username)}`,
});

/** Sign-ups per IP. */
export const signupLimiter = authRateLimit({
  envName: 'SIGNUP_RATE_LIMIT_MAX',
  fallback: 5,
  message: 'Too many sign-up attempts, please try again later.',
});

/** Requests that send an email (resend verification, password reset request), per IP. */
export const emailRequestLimiter = authRateLimit({
  envName: 'EMAIL_RATE_LIMIT_MAX',
  fallback: 5,
  message: EMAIL_MESSAGE,
});

/**
 * Requests that send an email, per TARGET address (one counter shared by both email routes): stops
 * anyone from flooding one inbox, even from many IPs. Place AFTER the body validation.
 */
export const emailRecipientLimiter = authRateLimit({
  envName: 'EMAIL_RECIPIENT_RATE_LIMIT_MAX',
  fallback: 3,
  message: EMAIL_MESSAGE,
  keyGenerator: (req) => `recipient:${normalizedKey(req.body.email)}`,
});

/** Link checks and confirmations (email verification, reset link check, reset confirm), per IP. */
export const tokenLimiter = authRateLimit({
  envName: 'TOKEN_RATE_LIMIT_MAX',
  fallback: 20,
  message: 'Too many attempts, please try again later.',
});

/**
 * Wrong current passwords on account changes (account update, account deletion) per logged-in user,
 * from any IP: someone holding a stolen session cannot guess the current password. Only a wrong
 * password counts (403 INVALID_PASSWORD, the only 403 a request can get after this limiter):
 * successful changes, validation errors and other limiters' 429s do not. Place AFTER requireAuth
 * and requireSelf (whose 403 must not reach this limiter).
 */
export const passwordCheckLimiter = authRateLimit({
  envName: 'ACCOUNT_PASSWORD_RATE_LIMIT_MAX',
  fallback: 5,
  message: 'Too many failed attempts, please try again later.',
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => res.statusCode !== 403,
  keyGenerator: (req) => `user:${req.user.id}`,
});

/**
 * Accepted email change requests per logged-in user (each one emails the current inbox). Only
 * requests that contain `new_email` and succeed are counted: a rejected request sends no email, and
 * wrong passwords are already limited by passwordCheckLimiter. Place AFTER requireAuth (it reads req.user).
 */
export const emailChangeLimiter = authRateLimit({
  envName: 'EMAIL_CHANGE_RATE_LIMIT_MAX',
  fallback: 3,
  message: EMAIL_MESSAGE,
  keyGenerator: (req) => `user:${req.user.id}`,
  skipFailedRequests: true,
  skip: (req) => req.body?.new_email === undefined,
});

/** Event image uploads per logged-in provider/admin. Place AFTER requireAuth + requireSelfOrAdmin. */
export const imageUploadLimiter = authRateLimit({
  envName: 'IMAGE_UPLOAD_RATE_LIMIT_MAX',
  fallback: 20,
  message: 'Too many image uploads, please try again later.',
  keyGenerator: (req) => `user:${req.user.id}`,
});

/** Origins allowed to use the session cookie: the configured frontends plus the API itself. */
const allowedOrigins = new Set([apiOrigin, ...trustedOrigins]);

/**
 * Whether a browser origin may use the API with credentials (CORS in app.js and originCheck).
 * @param {string|undefined} origin - value of the Origin header
 * @returns {boolean}
 */
export function isAllowedOrigin(origin) {
  return typeof origin === 'string' && allowedOrigins.has(origin);
}

/** Methods that never change state (the routes keep it that way), so they are not origin-checked. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** The origin of a Referer header, or null when it is missing or malformed. */
function refererOrigin(referer) {
  try {
    return referer ? new URL(referer).origin : null;
  } catch {
    return null;
  }
}

/**
 * Cross-site request forgery (CSRF) protection: refuses every state-changing request (POST, PUT,
 * PATCH, DELETE) sent by a page that is not an allowed origin. It replaces Better Auth's own origin
 * check, which only runs inside Better Auth's HTTP handler (not mounted in this app).
 *
 *   Origin header present - it must be an allowed origin; "null" (sandboxed or privacy-stripped
 *                           pages) is refused.
 *   Origin header missing - every current browser sends Origin on these methods, so the request
 *                           comes from a non-browser client (curl, a server, the tests). Such a
 *                           client has no victim's cookies to abuse, so it is allowed, unless a
 *                           Referer or Fetch Metadata header shows a cross-site browser request.
 *
 * GET/HEAD/OPTIONS are not checked: they must never change state. Responses to them are protected
 * by CORS (other origins cannot read them) and by the SameSite/Partitioned session cookie.
 * Responds 403 INVALID_ORIGIN through the error handler.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export function originCheck(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  const refuse = () => next(new AppError('Requests from this origin are not allowed.', 403, 'INVALID_ORIGIN'));

  const origin = req.get('origin');
  if (origin !== undefined) {
    return isAllowedOrigin(origin) ? next() : refuse();
  }

  const fromReferer = refererOrigin(req.get('referer'));
  if (fromReferer !== null && !isAllowedOrigin(fromReferer)) return refuse();
  const fetchSite = req.get('sec-fetch-site');
  if (fromReferer === null && (fetchSite === 'cross-site' || fetchSite === 'same-site')) return refuse();
  return next();
}
