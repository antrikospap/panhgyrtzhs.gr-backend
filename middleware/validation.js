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
      const isMissing = value === undefined || value === null || value === '';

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
