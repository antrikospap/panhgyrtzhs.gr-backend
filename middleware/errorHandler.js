import { errorResponse } from '../utils/responses.js';

/**
 * Custom application error carrying an HTTP status code and a machine-readable error code.
 */
export class AppError extends Error {
  /**
   * @param {string} message - human-readable error message
   * @param {number} [statusCode=500] - HTTP status code to respond with
   * @param {string} [code='INTERNAL_ERROR'] - short machine-readable error code
   */
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Centralized error-handling middleware. Differentiates between known AppError instances,
 * validation errors and unexpected errors, and responds using the standard response shape.
 * @param {Error} err
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export function errorHandler(err, req, res, next) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json(errorResponse(err.code, err.message));
  }

  if (err.name === 'ValidationError') {
    return res.status(400).json(errorResponse('VALIDATION_ERROR', err.message));
  }

  console.error(err);
  return res.status(500).json(errorResponse('INTERNAL_ERROR', 'An unexpected error occurred.'));
}
