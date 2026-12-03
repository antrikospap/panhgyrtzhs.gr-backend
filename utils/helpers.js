import { AppError } from '../middleware/errorHandler.js';

const athensDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Athens' });

/**
 * Today's date in Greece as YYYY-MM-DD (event dates are local to Greece).
 * @returns {string}
 */
export function todayInGreece() {
  return athensDate.format(new Date());
}

const athensParts = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Athens',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/**
 * How far Greek wall-clock time is ahead of UTC at a given instant (+2 h in winter, +3 h in summer).
 * @param {number} instantMs
 * @returns {number} milliseconds
 */
function athensOffsetMs(instantMs) {
  const p = Object.fromEntries(athensParts.formatToParts(new Date(instantMs)).map((part) => [part.type, part.value]));
  const wallAsUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return wallAsUtc - Math.floor(instantMs / 1000) * 1000;
}

/**
 * The instant an event starts, from its Greek local date and time (event dates are local to Greece).
 * @example eventStartsAt('2026-07-15', '20:30') // 2026-07-15T17:30:00.000Z (summer time, UTC+3)
 * @param {string} date - YYYY-MM-DD
 * @param {string} [time='00:00'] - HH:MM, 24-hour
 * @returns {Date}
 */
export function eventStartsAt(date, time = '00:00') {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  // Two passes settle the offset also on the days the clocks change.
  let instant = wall - athensOffsetMs(wall);
  instant = wall - athensOffsetMs(instant);
  return new Date(instant);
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
