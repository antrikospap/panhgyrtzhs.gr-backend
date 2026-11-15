/**
 * Checks whether a value is a non-empty string.
 * @param {*} value
 * @returns {boolean}
 */
export function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Checks whether a value is a valid ISO date string (YYYY-MM-DD).
 * @param {*} value
 * @returns {boolean}
 */
export function isValidDateString(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime());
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
 * Checks whether a value belongs to the given enum-like object's values.
 * @param {*} value
 * @param {Object} enumObject - e.g. ApprovalStatus from config/constants.js
 * @returns {boolean}
 */
export function isValidEnumValue(value, enumObject) {
  return Object.values(enumObject).includes(value);
}
