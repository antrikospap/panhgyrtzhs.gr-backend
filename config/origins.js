/**
 * Browser origins (scheme + host + port) of the frontends allowed to use this API with the
 * session cookie. One list drives every origin decision, so they can never disagree:
 *   - CORS (app.js): only these origins may send credentials and read the responses;
 *   - the origin check (middleware/security.js): state-changing requests from any other origin are refused;
 *   - Better Auth's `trustedOrigins` (config/auth.js).
 * The API's own origin (BETTER_AUTH_URL, e.g. Swagger UI at /api-docs) is always trusted on top of it.
 *
 * Environment:
 *   TRUSTED_ORIGINS - comma-separated origins, e.g. "https://panhgyrtzhs.onrender.com,http://localhost:5173".
 *                     Exact origins only: no paths, no wildcards. Every entry must be https:// in production.
 */

/**
 * Parses and validates TRUSTED_ORIGINS. A malformed entry stops the server from starting, because
 * a silently ignored typo would either lock the frontend out or hide a misconfiguration.
 * @returns {readonly string[]} normalized origins, e.g. ["https://app.example.gr"]
 * @throws {Error} for a malformed, wildcard, path-carrying, or (in production) non-https entry
 */
function resolveTrustedOrigins() {
  const isProduction = process.env.NODE_ENV === 'production';
  const entries = (process.env.TRUSTED_ORIGINS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  const origins = entries.map((entry) => {
    if (entry.includes('*')) {
      throw new Error(`TRUSTED_ORIGINS must list exact origins; wildcards are not allowed: "${entry}".`);
    }
    let url;
    try {
      url = new URL(entry);
    } catch {
      throw new Error(`TRUSTED_ORIGINS contains an invalid URL: "${entry}".`);
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new Error(`TRUSTED_ORIGINS entries must use http:// or https://: "${entry}".`);
    }
    if ((url.pathname !== '/' && url.pathname !== '') || url.search || url.hash || url.username || url.password) {
      throw new Error(`TRUSTED_ORIGINS entries must be bare origins (scheme://host[:port]) without a path: "${entry}".`);
    }
    if (isProduction && url.protocol !== 'https:') {
      throw new Error(`TRUSTED_ORIGINS must use https:// in production: "${entry}".`);
    }
    return url.origin;
  });

  return Object.freeze([...new Set(origins)]);
}

/** The frontend origins from TRUSTED_ORIGINS (normalized, without the API's own origin). */
export const trustedOrigins = resolveTrustedOrigins();
