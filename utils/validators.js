import { AuthRules, ProviderRegistrationRules } from '../config/constants.js';

/**
 * Checks whether a value is a safe local event image path under /images/events/ (no traversal).
 * @param {*} value
 * @returns {boolean}
 */
export function isLocalEventImagePath(value) {
  return typeof value === 'string' && !value.includes('..') && /^\/images\/events\/[a-zA-Z0-9._-]+$/.test(value);
}

/**
 * Checks whether a value is a non-empty string.
 * @param {*} value
 * @returns {boolean}
 */
export function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Checks whether a value is a real calendar date in ISO format (YYYY-MM-DD).
 * Impossible dates such as 2026-02-31, 2026-13-01 or 2025-02-29 are rejected (JavaScript's Date
 * would silently roll them over to another day).
 * @param {*} value
 * @returns {boolean}
 */
export function isValidDateString(value) {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;

  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * Checks whether a value is a string holding a non-negative amount with at most 2 decimals
 * (e.g. a query parameter "0", "15" or "12.50"). Rejects "abc", "-5", "1e3", "12.345", "" and arrays.
 * @param {*} value
 * @returns {boolean}
 */
export function isNonNegativeAmountString(value) {
  return typeof value === 'string' && /^\d{1,7}(\.\d{1,2})?$/.test(value);
}

/**
 * Checks whether a value is a finite number greater than or equal to zero.
 * @param {*} value
 * @returns {boolean}
 */
export function isNonNegativeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/**
 * Checks whether a value is a JSON number holding a positive safe integer (e.g. a body field
 * `"eventId": 101`). Strings such as "101" are refused: request bodies are JSON, so ids are numbers.
 * @param {*} value
 * @returns {boolean}
 */
export function isPositiveInteger(value) {
  return Number.isSafeInteger(value) && value >= 1;
}

/**
 * Returns a validator accepting a JSON integer from `min` to `max` (both included),
 * e.g. a rating of 1-5 or a number of tickets.
 * @param {number} min
 * @param {number} max
 * @returns {(value: *) => boolean}
 */
export function isIntegerBetween(min, max) {
  return (value) => Number.isSafeInteger(value) && value >= min && value <= max;
}

/**
 * Checks whether a value belongs to the given enum-like object's values.
 * @param {*} value
 * @param {Object} enumObject - e.g. ApprovalStatus from config/constants.js
 * @returns {boolean}
 */
export function isValidEnumValue(value, enumObject) {
  return Object.values(enumObject).includes(value);
}

/**
 * Checks whether a value is a string holding a positive integer id (e.g. a route param "101").
 * @param {*} value
 * @returns {boolean}
 */
export function isPositiveIntegerString(value) {
  return typeof value === 'string' && /^[1-9]\d{0,15}$/.test(value);
}

/**
 * Returns a validator accepting a non-empty string of at most `maxLength` characters (after trimming).
 * @param {number} maxLength
 * @returns {(value: *) => boolean}
 */
export function isTextUpTo(maxLength) {
  return (value) => isNonEmptyString(value) && value.trim().length <= maxLength;
}

/**
 * Checks whether a value is a plausibly valid email address (single "@", a dotted domain,
 * no whitespace, at most 254 characters). Leading/trailing whitespace is tolerated because
 * emails are trimmed before use.
 * @param {*} value
 * @returns {boolean}
 */
export function isValidEmail(value) {
  if (typeof value !== 'string') return false;
  const email = value.trim();
  return email.length <= AuthRules.EMAIL_MAX_LENGTH && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Checks whether a value is a valid username: 3-30 characters of letters, digits, "_" or ".".
 * @param {*} value
 * @returns {boolean}
 */
export function isValidUsername(value) {
  return (
    typeof value === 'string' &&
    value.length >= AuthRules.USERNAME_MIN_LENGTH &&
    value.length <= AuthRules.USERNAME_MAX_LENGTH &&
    AuthRules.USERNAME_PATTERN.test(value)
  );
}

/**
 * Checks whether a value is an acceptable password: a string of 8-128 characters.
 * @param {*} value
 * @returns {boolean}
 */
export function isValidPassword(value) {
  return (
    typeof value === 'string' &&
    value.length >= AuthRules.PASSWORD_MIN_LENGTH &&
    value.length <= AuthRules.PASSWORD_MAX_LENGTH
  );
}

/**
 * Checks whether a value is an absolute https:// URL of at most URL_MAX_LENGTH characters
 * (e.g. a link to an uploaded document). Other schemes (http:, javascript:, data:...) are refused.
 * @param {*} value
 * @returns {boolean}
 */
export function isHttpsUrl(value) {
  if (typeof value !== 'string' || value.length > ProviderRegistrationRules.URL_MAX_LENGTH) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname !== '';
  } catch {
    return false;
  }
}

/**
 * Checks whether a value looks like a phone number: 7-20 characters of digits, spaces, "+", "-",
 * "(" and ")", with at least 7 digits.
 * @param {*} value
 * @returns {boolean}
 */
export function isPhone(value) {
  if (typeof value !== 'string') return false;
  const phone = value.trim();
  return /^[0-9+\-() ]{7,20}$/.test(phone) && (phone.match(/\d/g) ?? []).length >= 7;
}

/**
 * Checks whether a value is a 24-hour time of day "HH:MM" (e.g. "09:30", "21:00").
 * @param {*} value
 * @returns {boolean}
 */
export function isTimeOfDay(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}
