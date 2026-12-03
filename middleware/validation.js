import { AppError } from './errorHandler.js';

/**
 * Creates a middleware requiring exactly one of the given fields to be present (non-empty)
 * in a request location, e.g. login by `email` OR `username`, but not both and not neither.
 * @param {'body'|'query'|'params'} location
 * @param {string[]} fields
 * @returns {import('express').RequestHandler}
 */
export function requireExactlyOne(location, fields) {
  return (req, res, next) => {
    const data = req[location] ?? {};
    const present = fields.filter((field) => data[field] !== undefined && data[field] !== null && data[field] !== '');
    if (present.length !== 1) {
      const list = fields.map((field) => `"${field}"`).join(' or ');
      return next(new AppError(`Provide exactly one of ${list}.`, 400, 'VALIDATION_ERROR'));
    }
    return next();
  };
}

/**
 * Creates a validation middleware that checks a given request location (body/query/params)
 * against a set of per-field validation rules.
 * @param {'body'|'query'|'params'} location - which part of the request to validate
 * @param {Object<string, {required?: boolean, validator: (value: any) => boolean, message?: string}>} rules
 *   - map of field name to { required, validator, message }
 * @returns {import('express').RequestHandler}
 */
export function validate(location, rules) {
  return (req, res, next) => {
    const data = req[location] ?? {};

    for (const [field, rule] of Object.entries(rules)) {
      const value = data[field];
      const isEmptyString = value === '';
      const isMissing = value === undefined || value === null || (isEmptyString && (rule.required || location !== 'body'));

      if (isMissing) {
        if (rule.required) {
          return next(new AppError(rule.message ?? `"${field}" is required.`, 400, 'VALIDATION_ERROR'));
        }
        continue;
      }

      if (!rule.validator(value)) {
        return next(new AppError(rule.message ?? `"${field}" is invalid.`, 400, 'VALIDATION_ERROR'));
      }
    }

    next();
  };
}

/**
 * Creates a middleware rejecting any field of a request location that is not in `allowed`
 * (400 VALIDATION_ERROR), so a misspelled or unsupported field is never silently ignored.
 * A missing or non-object location counts as empty.
 * @param {'body'|'query'|'params'} location
 * @param {string[]} allowed
 * @returns {import('express').RequestHandler}
 */
export function rejectUnknownFields(location, allowed) {
  return (req, res, next) => {
    const data = req[location];
    if (data === undefined || data === null) return next();
    if (typeof data !== 'object' || Array.isArray(data)) {
      return next(new AppError(`The request ${location} must be a JSON object.`, 400, 'VALIDATION_ERROR'));
    }
    const unknown = Object.keys(data).filter((field) => !allowed.includes(field));
    if (unknown.length) {
      return next(new AppError(`Unknown field(s): ${unknown.map((f) => `"${f}"`).join(', ')}.`, 400, 'VALIDATION_ERROR'));
    }
    return next();
  };
}

/**
 * Creates a middleware requiring at least one of the given fields to be present (non-empty).
 * @param {'body'|'query'|'params'} location
 * @param {string[]} fields
 * @returns {import('express').RequestHandler}
 */
export function requireAtLeastOne(location, fields) {
  return (req, res, next) => {
    const data = req[location] ?? {};
    const present = fields.some((field) => data[field] !== undefined && data[field] !== null && data[field] !== '');
    if (!present) {
      const list = fields.map((field) => `"${field}"`).join(', ');
      return next(new AppError(`Provide at least one of ${list}.`, 400, 'VALIDATION_ERROR'));
    }
    return next();
  };
}
