import { AppError } from './errorHandler.js';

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
