import { randomUUID } from 'crypto';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { username } from 'better-auth/plugins';
import { AuthRules, UserRole } from './constants.js';
import { trustedOrigins } from './origins.js';
import { authDb, nextUserId } from '../data/authStore.js';
import { hashPassword, verifyPassword } from '../utils/password.js';
import {
  sendVerificationEmail,
  sendExistingAccountNotice,
  sendPendingSignUpNotice,
  sendPasswordResetEmail,
  sendEmailChangeConfirmation,
  sendEmailChangeVerification,
} from '../services/emailService.js';
import { EmailTokenPurpose, emailTokenPurpose } from '../utils/emailTokens.js';
import { createUserProfile, deleteUserProfile, syncUserProfile } from '../services/usersService.js';
import { releaseUserActivity } from '../services/userEventsService.js';

/**
 * Better Auth configuration (email + password with username and email verification).
 *
 * The app does not mount Better Auth's own HTTP handler (/api/auth/*). Every auth endpoint
 * is an Express route (routes -> controllers -> services) that calls `auth.api.*` on the
 * server, so validation, rate limiting and the standard response shape always apply.
 *
 * Environment:
 *   BETTER_AUTH_SECRET  - signing/encryption secret. REQUIRED in every environment except tests,
 *                         at least 32 characters of random data (see .env.example).
 *   BETTER_AUTH_URL     - public base URL of this API, used for email links and the Secure cookie flag.
 *                         REQUIRED and https:// in production; defaults to http://localhost:PORT elsewhere.
 *   TRUSTED_ORIGINS     - comma-separated frontend origins allowed to use the session cookie (config/origins.js)
 *   CROSS_SITE_COOKIES  - "true" when the frontend is on a different SITE than the API (e.g. two
 *                         *.onrender.com hosts, see resolveCrossSiteCookies). Default "false".
 *   FRONTEND_URL        - public base URL of the frontend: every email link opens one of its pages
 *                         (/verify-email, /reset-password, /email-change). REQUIRED except in tests;
 *                         https:// in production.
 */

const MIN_SECRET_LENGTH = 32;

/**
 * Secrets that must never be used: Better Auth's public built-in defaults (used when no secret
 * is configured) and obvious placeholders. Anyone knowing them can forge verification tokens
 * and, once login exists, session cookies.
 */
const KNOWN_WEAK_SECRETS = new Set([
  'better-auth-secret-123456789',
  'better-auth-secret-12345678901234567890',
  'changeme',
  'secret',
]);

/**
 * Returns the configured Better Auth secret, or stops the server from starting when it is
 * missing, too short or a publicly known value. The check runs in every environment
 * (including an unset NODE_ENV) so that a forgotten secret fails safe instead of silently
 * falling back to Better Auth's public default. Only the test runner (NODE_ENV=test) is exempt,
 * and even there an explicitly provided secret is used as-is.
 * @returns {string|undefined}
 * @throws {Error} when the secret is missing or weak outside tests
 */
function resolveAuthSecret() {
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  if (process.env.NODE_ENV === 'test') return secret || undefined;

  const hint = 'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"';
  if (!secret) {
    throw new Error(`BETTER_AUTH_SECRET is not set. Add it to .env. ${hint}`);
  }
  if (secret.length < MIN_SECRET_LENGTH || KNOWN_WEAK_SECRETS.has(secret.toLowerCase())) {
    throw new Error(`BETTER_AUTH_SECRET is too weak (needs at least ${MIN_SECRET_LENGTH} random characters). ${hint}`);
  }
  return secret;
}

const isProduction = process.env.NODE_ENV === 'production';

/**
 * Returns the public base URL of the API (used for email links and, by Better Auth, to decide
 * whether cookies are marked Secure).
 *
 *   - Production: BETTER_AUTH_URL is REQUIRED and must be an https:// URL, otherwise the server
 *     refuses to start. Better Auth only marks the session cookie `Secure` for https base URLs, so an
 *     http URL would let the session cookie travel over plain HTTP, where it can be stolen.
 *   - Other environments: defaults to http://localhost:PORT for local development.
 *   - Any environment: a malformed URL stops the server.
 *
 * @returns {string}
 * @throws {Error} when the URL is missing/insecure in production or malformed
 */
function resolveBaseURL() {
  const configured = process.env.BETTER_AUTH_URL?.trim();
  if (!configured) {
    if (isProduction) {
      throw new Error('BETTER_AUTH_URL must be set in production to the public https:// URL of the API.');
    }
    return `http://localhost:${process.env.PORT || 3000}`;
  }

  let url;
  try {
    url = new URL(configured);
  } catch {
    throw new Error(`BETTER_AUTH_URL is not a valid URL: "${configured}".`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`BETTER_AUTH_URL must use http:// or https://, got "${url.protocol}".`);
  }
  if (isProduction && url.protocol !== 'https:') {
    throw new Error(
      'BETTER_AUTH_URL must use https:// in production, otherwise the session cookie is not marked Secure.',
    );
  }
  return url.href.replace(/\/$/, '');
}

/**
 * Whether the session cookie must work for a frontend on a different SITE than the API.
 *
 * A "site" is the scheme + registrable domain. `onrender.com` is on the Public Suffix List, so
 * `app.onrender.com` and `api.onrender.com` are DIFFERENT sites: a SameSite=Lax cookie set by the API
 * is never sent with the frontend's requests. Same-site setups (custom domains app.example.gr +
 * api.example.gr, or a frontend rewrite that proxies /api to the API) keep the default Lax cookie,
 * which is the safest and most compatible option.
 *
 * CROSS_SITE_COOKIES=true switches the session cookie to `SameSite=None; Secure; Partitioned`:
 *   - None lets the frontend's cross-site requests carry it;
 *   - Partitioned (CHIPS) keys it to the top-level site that set it (the frontend), so it is only
 *     ever sent when the frontend is the page in the address bar, never when another website calls
 *     the API. Browsers without CHIPS support (Safari before 26.2) may refuse the cookie entirely.
 * It requires TRUSTED_ORIGINS, because CORS and the origin check are then the main protection.
 * @returns {boolean}
 * @throws {Error} for a value other than "true"/"false", or cross-site mode without TRUSTED_ORIGINS
 */
function resolveCrossSiteCookies() {
  const configured = process.env.CROSS_SITE_COOKIES?.trim().toLowerCase();
  if (!configured || configured === 'false') return false;
  if (configured !== 'true') {
    throw new Error(`CROSS_SITE_COOKIES must be "true" or "false"; got "${process.env.CROSS_SITE_COOKIES}".`);
  }
  if (trustedOrigins.length === 0) {
    throw new Error('CROSS_SITE_COOKIES=true requires TRUSTED_ORIGINS (the frontend origin, e.g. https://panhgyrtzhs.onrender.com).');
  }
  return true;
}

/** The frontend the tests act as when they set no FRONTEND_URL (the Vite dev server). */
const TEST_FRONTEND_URL = 'http://localhost:5173';

/**
 * Returns the public base URL of the FRONTEND whose pages handle the email links
 * (e.g. https://panhgyrtzhs.gr). Every email link opens one of its pages, which reads `token` and
 * shows a confirm button (or the new-password form) before calling the API with a POST:
 *   /verify-email   -> POST /usersignup/verify
 *   /email-change   -> POST /email-change
 *   /reset-password -> GET /password-reset?token= (check only) + POST /password-reset/confirm
 * The links never open the API itself: a GET must never change state, and mail scanners open links.
 *
 * REQUIRED in every environment except tests (NODE_ENV=test defaults to http://localhost:5173), so a
 * forgotten value stops the server instead of sending links nobody can use. It may carry a path (a
 * frontend served under a sub-folder) but no query or fragment. Must be https:// in production: the
 * links carry live tokens.
 * @returns {string} the URL without a trailing slash
 * @throws {Error} when the URL is missing (outside tests), malformed, not http(s), has a
 *   query/fragment, or is http in production
 */
function resolveFrontendURL() {
  const configured = process.env.FRONTEND_URL?.trim() || (process.env.NODE_ENV === 'test' ? TEST_FRONTEND_URL : '');
  if (!configured) {
    throw new Error(
      'FRONTEND_URL is not set. Add the public URL of the frontend to .env (e.g. FRONTEND_URL=http://localhost:5173 for local development): every email link opens one of its pages.',
    );
  }

  let url;
  try {
    url = new URL(configured);
  } catch {
    throw new Error(`FRONTEND_URL is not a valid URL: "${configured}".`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`FRONTEND_URL must use http:// or https://, got "${url.protocol}".`);
  }
  if (url.search || url.hash || url.username || url.password) {
    throw new Error(`FRONTEND_URL must be a plain base URL without query, fragment or credentials: "${configured}".`);
  }
  if (isProduction && url.protocol !== 'https:') {
    throw new Error('FRONTEND_URL must use https:// in production: the email links carry live tokens.');
  }
  return url.href.replace(/\/$/, '');
}

const secret = resolveAuthSecret();
const baseURL = resolveBaseURL();
const crossSiteCookies = resolveCrossSiteCookies();
const frontendURL = resolveFrontendURL();

/** The API's own origin (e.g. https://api.panhgyrtzhs.gr): always trusted, e.g. for Swagger UI. */
export const apiOrigin = new URL(baseURL).origin;

/** Whether the session cookie is in cross-site mode (see resolveCrossSiteCookies). */
export const usesCrossSiteCookies = crossSiteCookies;

/**
 * Builds an email link to a frontend page (see resolveFrontendURL). The page path is appended to the
 * base URL, so a FRONTEND_URL with a sub-folder keeps it.
 * @param {string} page - e.g. '/verify-email'
 * @param {string} token
 * @returns {string}
 */
function buildEmailLink(page, token) {
  const url = new URL(`${frontendURL}${page}`);
  url.searchParams.set('token', token);
  return url.toString();
}

/**
 * The link the user clicks to verify their email: the frontend's /verify-email page, whose confirm
 * button sends POST /usersignup/verify { token }.
 * @param {string} token - signed verification token generated by Better Auth
 * @returns {string}
 */
function buildVerificationUrl(token) {
  return buildEmailLink('/verify-email', token);
}

/**
 * The link the user opens to reset their password: the frontend's /reset-password page, which checks
 * the link (GET /password-reset?token=...) and submits the new password to POST /password-reset/confirm.
 * @param {string} token - single-use reset token generated by Better Auth
 * @returns {string}
 */
function buildPasswordResetUrl(token) {
  return buildEmailLink('/reset-password', token);
}

/**
 * The link of both email-change emails (the approval sent to the current address, then the
 * confirmation sent to the new address): the frontend's /email-change page, whose confirm button
 * sends POST /email-change { token }.
 * @param {string} token - signed email-change token generated by Better Auth
 * @returns {string}
 */
function buildEmailChangeUrl(token) {
  return buildEmailLink('/email-change', token);
}

/** Display name used in emails. */
const greetingName = (user) => user.displayUsername ?? user.name;

export const auth = betterAuth({
  appName: 'panhgyrtzhs.gr',
  baseURL,
  secret,
  trustedOrigins: [...trustedOrigins],
  telemetry: { enabled: false },

  database: memoryAdapter(authDb),

  advanced: {
    // Production cookies are always Secure (HTTPS only), independent of how the URL was configured.
    // Elsewhere Better Auth decides from the base URL (http://localhost -> not Secure, so local dev works).
    // Cross-site mode (resolveCrossSiteCookies) needs SameSite=None, which browsers accept only with
    // Secure, plus Partitioned so only the frontend's pages ever send the cookie.
    ...((isProduction || crossSiteCookies) && { useSecureCookies: true }),
    ...(crossSiteCookies && { defaultCookieAttributes: { sameSite: 'none', secure: true, partitioned: true } }),
    database: {
      // Users keep the project's sequential numeric ids (as strings); other tables get UUIDs.
      generateId: ({ model }) => (model === 'user' ? nextUserId() : randomUUID()),
    },
  },

  user: {
    additionalFields: {
      // input: false -> clients can never set these through sign-up.
      role: { type: 'string', required: false, defaultValue: UserRole.USER, input: false },
      isBanned: { type: 'boolean', required: false, defaultValue: false, input: false },
    },

    // Email change in two steps (services/accountService.js): the CURRENT inbox approves first, then
    // the NEW inbox proves it is reachable; only then is the email replaced. A new address that is
    // already registered gets the same response and no email, so nothing reveals registered emails.
    changeEmail: {
      enabled: true,
      sendChangeEmailConfirmation: async ({ user, newEmail, token }) => {
        void sendEmailChangeConfirmation({
          to: user.email,
          username: greetingName(user),
          newEmail,
          url: buildEmailChangeUrl(token),
        });
      },
    },

    // Self-service deletion (DELETE /users/{username}, password required). Removes the user, its
    // sessions and credentials; the user.delete.after hook removes the profile in data/users.js.
    deleteUser: { enabled: true },
  },

  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    autoSignIn: false,
    minPasswordLength: AuthRules.PASSWORD_MIN_LENGTH,
    maxPasswordLength: AuthRules.PASSWORD_MAX_LENGTH,
    password: { hash: hashPassword, verify: verifyPassword },
    // Any sign-up with a registered email, verified or not, gets Better Auth's generic duplicate
    // response: nothing is created, nothing is replaced, and the response is identical. The owner
    // is told by email instead. A still-unverified account is never overwritten (that would let
    // anyone cancel someone else's pending sign-up); its owner reclaims it by password reset.
    onExistingUserSignUp: async ({ user }) => {
      // Not awaited: the response time must not reveal whether the email exists.
      void (user.emailVerified ? sendExistingAccountNotice({ to: user.email }) : sendPendingSignUpNotice({ to: user.email }));
    },

    // Password reset: proves control of the inbox, so it is also how the real owner reclaims an
    // account someone else registered with their email.
    resetPasswordTokenExpiresIn: AuthRules.PASSWORD_RESET_TOKEN_EXPIRES_IN_SECONDS,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, token }) => {
      // Not awaited: the response time must not reveal whether the email exists.
      void sendPasswordResetEmail({
        to: user.email,
        username: user.displayUsername ?? user.name,
        url: buildPasswordResetUrl(token),
      });
    },
    onPasswordReset: async ({ user }) => {
      // The reset link reached the inbox, so the email is proven: mark it verified.
      if (!user.emailVerified) {
        const context = await auth.$context;
        await context.internalAdapter.updateUser(user.id, { emailVerified: true });
      }
    },
  },

  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: false,
    expiresIn: AuthRules.VERIFICATION_TOKEN_EXPIRES_IN_SECONDS,
    sendVerificationEmail: async ({ user, token }) => {
      // Better Auth also uses this callback for step 2 of an email change (`user.email` is then the
      // NEW address): that email gets its own text and link.
      if (emailTokenPurpose(token) === EmailTokenPurpose.EMAIL_CHANGE_VERIFICATION) {
        void sendEmailChangeVerification({ to: user.email, username: greetingName(user), url: buildEmailChangeUrl(token) });
        return;
      }
      // Not awaited (Better Auth recommendation) to avoid timing attacks.
      void sendVerificationEmail({
        to: user.email,
        username: user.displayUsername ?? user.name,
        url: buildVerificationUrl(token),
      });
    },
  },

  databaseHooks: {
    session: {
      create: {
        // Banned accounts can never obtain a session (login fails with the standard message).
        before: async (session, context) => {
          const user = await context?.context.internalAdapter.findUserById(session.userId);
          if (!user || user.isBanned) return false;
          return undefined;
        },
      },
    },
    user: {
      create: {
        after: async (user) => {
          createUserProfile({
            id: Number(user.id),
            username: user.username,
            email: user.email,
            role: user.role,
            isBanned: user.isBanned,
          });
        },
      },
      update: {
        // An email change is checked when the new address is first requested, but someone may sign up
        // with that address before the change is confirmed: never let two accounts share an email.
        before: async (data) => {
          if (typeof data.email !== 'string') return undefined;
          const context = await auth.$context;
          if (await context.internalAdapter.findUserByEmail(data.email.toLowerCase())) {
            throw new APIError('CONFLICT', {
              code: 'EMAIL_UNAVAILABLE',
              message: 'This email address is no longer available. Your email was not changed.',
            });
          }
          return undefined;
        },
        // The Better Auth store is the single source of truth: mirror every change (ban status,
        // username, email, role) into data/users.js so the rest of the app never reads stale data.
        after: async (user) => {
          syncUserProfile({
            id: Number(user.id),
            username: user.username,
            email: user.email,
            role: user.role,
            isBanned: user.isBanned,
          });
        },
      },
      delete: {
        after: async (user) => {
          deleteUserProfile(Number(user.id));
          // A deleted applicant's PENDING provider registration is withdrawn. Imported here, not at
          // the top: that service imports this module (no import cycle at load time).
          const { withdrawPendingRequests } = await import('../services/providerRegistrationService.js');
          withdrawPendingRequests(Number(user.id));
          // Its reservations go back on sale and its interests are removed (payments and ratings stay).
          releaseUserActivity(Number(user.id));
        },
      },
    },
  },

  plugins: [
    username({
      minUsernameLength: AuthRules.USERNAME_MIN_LENGTH,
      maxUsernameLength: AuthRules.USERNAME_MAX_LENGTH,
    }),
  ],
});
