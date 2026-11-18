/**
 * Express "trust proxy" setting, from TRUST_PROXY.
 *
 * Behind a reverse proxy (Render, nginx, Heroku...) every request reaches Express from the proxy's IP;
 * the real client IP is in X-Forwarded-For. Without the right setting, rate limiting sees ONE IP for
 * all users: one attacker's failed logins would then lock everybody out. Trusting too much is just as
 * bad: `true` trusts any X-Forwarded-For value a client sends, so attackers could pick a fresh IP for
 * every request and bypass the limits.
 *
 *   TRUST_PROXY=1                  number of proxies in front of the app (Render: 1)
 *   TRUST_PROXY=loopback,10.0.0.0/8 the proxies' addresses (Express syntax)
 *   TRUST_PROXY=false              no proxy (the app is reached directly)
 *
 * REQUIRED in production, where a forgotten value would silently break rate limiting.
 */

/**
 * @returns {number|string|false} the value for app.set('trust proxy'), or false for none
 * @throws {Error} when missing in production, or set to the unsafe value "true"
 */
export function resolveTrustProxy() {
  const configured = process.env.TRUST_PROXY?.trim();

  if (!configured) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'TRUST_PROXY must be set in production: the number of reverse proxies in front of the app (TRUST_PROXY=1 on Render), or TRUST_PROXY=false if there is none. Otherwise rate limiting sees every user as the same IP.',
      );
    }
    return false;
  }
  if (configured.toLowerCase() === 'false' || configured === '0') return false;
  if (configured.toLowerCase() === 'true') {
    throw new Error(
      'TRUST_PROXY=true trusts any X-Forwarded-For header a client sends, which lets attackers bypass rate limiting. Set the number of proxies instead (TRUST_PROXY=1 on Render).',
    );
  }
  if (/^\d+$/.test(configured)) return Number(configured);
  return configured;
}
