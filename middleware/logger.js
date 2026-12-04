/** Query parameters whose values must never appear in logs (e.g. the email verification token). */
const SENSITIVE_QUERY_PARAMS = ['token'];

/**
 * Returns the request URL with the values of sensitive query parameters replaced by "[REDACTED]".
 * @param {string} originalUrl - e.g. "/password-reset?token=eyJ..."
 * @returns {string}
 */
function redactUrl(originalUrl) {
  const queryStart = originalUrl.indexOf('?');
  if (queryStart === -1) return originalUrl;

  const params = new URLSearchParams(originalUrl.slice(queryStart + 1));
  let redacted = false;
  for (const name of SENSITIVE_QUERY_PARAMS) {
    if (params.has(name)) {
      params.set(name, '[REDACTED]');
      redacted = true;
    }
  }
  return redacted ? `${originalUrl.slice(0, queryStart)}?${params.toString()}` : originalUrl;
}

/**
 * Simple request logger middleware. Logs method, URL, status code and response time for every request.
 * Values of sensitive query parameters (see SENSITIVE_QUERY_PARAMS) are redacted.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export function logger(req, res, next) {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(`[${new Date().toISOString()}] ${req.method} ${redactUrl(req.originalUrl)} ${res.statusCode} - ${duration}ms`);
  });
  next();
}
