/**
 * Helpers for the signed email tokens Better Auth puts in verification links (HS256 JWTs).
 *
 * The same Better Auth endpoint (auth.api.verifyEmail) handles three kinds of token, told apart by
 * their payload:
 *   - sign-up verification:            { email }
 *   - email change, approval by the current inbox: { email, updateTo, requestType: 'change-email-confirmation' }
 *   - email change, proof of the new inbox:        { email, updateTo, requestType: 'change-email-verification' }
 *
 * The app reads the payload only to route a token to the right email text and link endpoint.
 * It NEVER trusts the payload for a decision: the signature and expiry are always checked by
 * Better Auth when the link is used.
 */

/** Email-token kinds (EmailTokenPurpose). */
export const EmailTokenPurpose = Object.freeze({
  SIGN_UP: 'sign-up',
  EMAIL_CHANGE_CONFIRMATION: 'change-email-confirmation',
  EMAIL_CHANGE_VERIFICATION: 'change-email-verification',
});

/**
 * Reads the (unverified) payload of an email token.
 * @param {string} token
 * @returns {{email?: string, updateTo?: string, requestType?: string}|null} null if malformed
 */
export function readEmailTokenPayload(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf-8'));
    return payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : null;
  } catch {
    return null;
  }
}

/**
 * Tells which kind of email token this is.
 * @param {string} token
 * @returns {string|null} one of EmailTokenPurpose, or null when the token is malformed or unknown
 */
export function emailTokenPurpose(token) {
  const payload = readEmailTokenPayload(token);
  if (!payload) return null;
  if (payload.updateTo === undefined) return EmailTokenPurpose.SIGN_UP;
  if (payload.requestType === EmailTokenPurpose.EMAIL_CHANGE_CONFIRMATION) return EmailTokenPurpose.EMAIL_CHANGE_CONFIRMATION;
  if (payload.requestType === EmailTokenPurpose.EMAIL_CHANGE_VERIFICATION) return EmailTokenPurpose.EMAIL_CHANGE_VERIFICATION;
  return null; // e.g. Better Auth's legacy one-step change, which this app never issues
}
