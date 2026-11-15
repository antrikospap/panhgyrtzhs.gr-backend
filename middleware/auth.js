/**
 * Placeholder authentication middleware. Currently a no-op; teammate B will implement
 * real token verification and role checks here.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export function auth(req, res, next) {
  next();
}
