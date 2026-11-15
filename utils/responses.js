/**
 * Builds a standardized success response payload.
 * @param {*} [data] - the payload to return
 * @param {string} [message] - optional human-readable message
 * @returns {{success: true, data: *, error: null, message: string}}
 */
export function successResponse(data = null, message = '') {
  return { success: true, data, error: null, message };
}

/**
 * Builds a standardized error response payload.
 * @param {string} error - short error code/type (e.g. "NOT_FOUND", "VALIDATION_ERROR")
 * @param {string} [message] - human-readable error message
 * @returns {{success: false, data: null, error: string, message: string}}
 */
export function errorResponse(error, message = '') {
  return { success: false, data: null, error, message };
}
