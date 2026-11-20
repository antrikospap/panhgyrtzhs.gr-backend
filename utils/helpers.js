import { AppError } from '../middleware/errorHandler.js';

/**
 * Computes the next sequential integer id for a mock-data collection.
 * @param {Array<Object>} collection - array of objects with a numeric id-like field
 * @param {string} [idField='id'] - the name of the id field (e.g. "eventID")
 * @returns {number}
 */
export function getNextId(collection, idField = 'id') {
  if (collection.length === 0) return 1;
  return Math.max(...collection.map((item) => item[idField])) + 1;
}

const athensDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Athens' });

/**
 * Today's date in Greece as YYYY-MM-DD (event dates are local to Greece).
 * @returns {string}
 */
export function todayInGreece() {
  return athensDate.format(new Date());
}

/**
 * Placeholder route handler for documented endpoints that are not implemented yet.
 * Responds 501 NOT_IMPLEMENTED through the error handler.
 * @param {string} feature - human-readable name, e.g. "Account update"
 * @returns {import('express').RequestHandler}
 */
export function notImplemented(feature) {
  return (req, res, next) => {
    next(new AppError(`${feature} is not implemented yet.`, 501, 'NOT_IMPLEMENTED'));
  };
}

/**
 * Wraps an async Express route handler so that rejected promises/thrown errors
 * are forwarded to the centralized error-handling middleware via next().
 * @param {Function} fn - async (req, res, next) => void
 * @returns {import('express').RequestHandler}
 */
export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
