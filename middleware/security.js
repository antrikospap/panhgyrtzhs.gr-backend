import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import { errorResponse } from '../utils/responses.js';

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
 */
export const securityHeaders = helmet();

/**
 * Gzip-compresses response bodies. Clients can opt out with the `x-no-compression` header.
 */
export const compressResponses = compression({
  filter: (req, res) => (req.headers['x-no-compression'] ? false : compression.filter(req, res)),
});

/**
 * Global API rate limiter: limits each client IP to RATE_LIMIT_MAX requests per RATE_LIMIT_WINDOW_MS.
 */
export const apiLimiter = rateLimit({
  windowMs: envInt('RATE_LIMIT_WINDOW_MS', FIFTEEN_MINUTES),
  limit: envInt('RATE_LIMIT_MAX', 100),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: rateLimitHandler('Too many requests, please try again later.'),
});

/**
 * Stricter limiter for sensitive endpoints (login, signup, password reset).
 * Attach per-route, e.g. `router.post('/users/login', authLimiter, login)`.
 */
export const authLimiter = rateLimit({
  windowMs: envInt('AUTH_RATE_LIMIT_WINDOW_MS', FIFTEEN_MINUTES),
  limit: envInt('AUTH_RATE_LIMIT_MAX', 5),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: rateLimitHandler('Too many attempts, please try again later.'),
});
