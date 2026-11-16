/**
 * Email delivery service.
 *
 * No real email provider is configured yet. The transport is chosen explicitly with EMAIL_TRANSPORT:
 *
 *   console  - keep the email in the dev outbox AND print it (with its links) to the console.
 *              Default when NODE_ENV=development.
 *   memory   - keep the email in the dev outbox only (read by tests). Default when NODE_ENV=test.
 *   disabled - send nothing and keep nothing; logs that the email was not sent (no contents).
 *              Default in every other case, including production and an unset NODE_ENV (fail safe).
 *
 * Emails contain live secrets (verification and password reset links), so `console` and `memory`
 * are REFUSED in production: the server will not start. The dev outbox keeps only the most recent
 * EMAIL_OUTBOX_LIMIT messages, so it cannot grow without bound.
 * Plug a real provider (e.g. nodemailer/SMTP or an email API) into `deliver()` as a new transport.
 */

/** Allowed EMAIL_TRANSPORT values. */
export const EmailTransport = Object.freeze({
  CONSOLE: 'console',
  MEMORY: 'memory',
  DISABLED: 'disabled',
});

/** Maximum number of emails kept in the dev outbox (oldest are dropped first). */
export const EMAIL_OUTBOX_LIMIT = 100;

/**
 * Resolves the email transport from EMAIL_TRANSPORT / NODE_ENV.
 * @returns {string} one of EmailTransport
 * @throws {Error} for an unknown value, or a transport that would expose email contents in production
 */
function resolveTransport() {
  const nodeEnv = process.env.NODE_ENV;
  const configured = process.env.EMAIL_TRANSPORT?.trim().toLowerCase();
  const defaults = { development: EmailTransport.CONSOLE, test: EmailTransport.MEMORY };
  const transport = configured || defaults[nodeEnv] || EmailTransport.DISABLED;

  if (!Object.values(EmailTransport).includes(transport)) {
    throw new Error(`EMAIL_TRANSPORT must be one of ${Object.values(EmailTransport).join(', ')}; got "${configured}".`);
  }
  if (nodeEnv === 'production' && transport !== EmailTransport.DISABLED) {
    throw new Error(
      `EMAIL_TRANSPORT="${transport}" is not allowed in production: it keeps email contents (verification and password reset links) in logs or memory.`,
    );
  }
  return transport;
}

const transport = resolveTransport();

if (transport === EmailTransport.CONSOLE) {
  console.warn('[email] Development email transport: emails, including verification and reset links, are printed to the console. Never use it on a real server.');
} else if (transport === EmailTransport.DISABLED && process.env.NODE_ENV !== 'production') {
  console.warn('[email] Email delivery is disabled (NODE_ENV is not "development" or "test"): verification and password reset emails will not be sent.');
}

/**
 * @typedef {Object} OutgoingEmail
 * @property {string} to
 * @property {string} subject
 * @property {string} text
 * @property {Date} sentAt
 */

/** @type {OutgoingEmail[]} */
const devOutbox = [];

/**
 * Delivers one email through the configured transport.
 * @param {{to: string, subject: string, text: string}} message
 * @returns {Promise<void>}
 */
async function deliver({ to, subject, text }) {
  if (transport === EmailTransport.DISABLED) {
    console.error(`[email] Email delivery is disabled: "${subject}" was not sent.`);
    return;
  }

  devOutbox.push({ to, subject, text, sentAt: new Date() });
  if (devOutbox.length > EMAIL_OUTBOX_LIMIT) devOutbox.splice(0, devOutbox.length - EMAIL_OUTBOX_LIMIT);

  if (transport === EmailTransport.CONSOLE) {
    console.info(`[email:dev] To: ${to} | ${subject}\n${text}`);
  }
}

/**
 * The active transport (one of EmailTransport).
 * @returns {string}
 */
export function getEmailTransport() {
  return transport;
}

/**
 * Sends the email-verification link to a newly registered user.
 * @param {{to: string, username: string, url: string}} data
 * @returns {Promise<void>}
 */
export function sendVerificationEmail({ to, username, url }) {
  return deliver({
    to,
    subject: 'Verify your email address - panhgyrtzhs.gr',
    text: `Hello ${username},\n\nConfirm your email address to activate your panhgyrtzhs.gr account:\n${url}\n\nThe link expires in 1 hour. If you did NOT create this account, do not click the link: someone may have used your email address. Ignore this email and the account will be deleted automatically.`,
  });
}

/**
 * Sends the password reset link. Also the way an inbox owner reclaims an account that someone
 * else registered with their email (the reset verifies the email and logs out all other sessions).
 * @param {{to: string, username: string, url: string}} data
 * @returns {Promise<void>}
 */
export function sendPasswordResetEmail({ to, username, url }) {
  return deliver({
    to,
    subject: 'Reset your password - panhgyrtzhs.gr',
    text: `Hello ${username},\n\nUse this link to choose a new password for your panhgyrtzhs.gr account:\n${url}\n\nThe link expires in 1 hour and works once. If you did not ask for this, ignore this email; your password stays the same.`,
  });
}

/**
 * Notifies an existing account owner that someone tried to sign up with their email.
 * Sent instead of an error response, so sign-up never reveals which emails are registered.
 * @param {{to: string}} data
 * @returns {Promise<void>}
 */
export function sendExistingAccountNotice({ to }) {
  return deliver({
    to,
    subject: 'Sign-up attempt with your email - panhgyrtzhs.gr',
    text: 'Someone tried to create a panhgyrtzhs.gr account with your email address. If this was you, sign in instead, or use "Forgot password" if you do not know the password. If not, you can safely ignore this email.',
  });
}

/**
 * Returns the emails captured in the dev outbox, oldest first (always empty with the `disabled`
 * transport, which is the only one allowed in production).
 * @returns {OutgoingEmail[]}
 */
export function getDevOutbox() {
  return [...devOutbox];
}
