/**
 * Email delivery service.
 *
 * The transport is chosen explicitly with EMAIL_TRANSPORT:
 *
 *   smtp     - send real emails through an SMTP server (nodemailer). Works with any SMTP provider:
 *              the Mailtrap sandbox for testing, or Brevo, Mailgun, Amazon SES, Postmark, Resend,
 *              Mailtrap live sending, etc. for real delivery. Never the default: it must be set
 *              explicitly, together with SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and EMAIL_FROM.
 *   console  - keep the email in the dev outbox AND print it (with its links) to the console.
 *              Default when NODE_ENV=development.
 *   memory   - keep the email in the dev outbox only (read by tests). Default when NODE_ENV=test.
 *   disabled - send nothing and keep nothing; logs that the email was not sent (no contents).
 *              Default in every other case, including production and an unset NODE_ENV (fail safe).
 *
 * Emails contain live secrets (verification and password reset links), so:
 *   - `console` and `memory` are REFUSED in production: the server will not start.
 *   - the Mailtrap sandbox is REFUSED in production: it captures emails instead of delivering them,
 *     which would leave every live link in an inbox the team can read.
 *   - SMTP credentials and emails never travel in plain text: port 465 uses TLS from the start and
 *     every other port requires STARTTLS (the send fails if the server does not offer it).
 *   - delivery errors are logged WITHOUT the email contents.
 * The dev outbox keeps only the most recent EMAIL_OUTBOX_LIMIT messages, so it cannot grow without
 * bound. Emails sent through `smtp` are never kept in the dev outbox.
 */

import nodemailer from 'nodemailer';

/** Allowed EMAIL_TRANSPORT values. */
export const EmailTransport = Object.freeze({
  SMTP: 'smtp',
  RESEND: 'resend',
  BREVO: 'brevo',
  CONSOLE: 'console',
  MEMORY: 'memory',
  DISABLED: 'disabled',
});

/** Transports that keep email contents in logs or memory (never allowed in production). */
const CONTENT_EXPOSING_TRANSPORTS = Object.freeze([EmailTransport.CONSOLE, EmailTransport.MEMORY]);

/** Environment variables required by the smtp transport. */
const REQUIRED_SMTP_VARS = Object.freeze(['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'EMAIL_FROM']);

/** SMTP hosts that capture emails for testing and must never be used in production. */
const SANDBOX_SMTP_HOSTS = Object.freeze(['sandbox.smtp.mailtrap.io']);

/** Port on which SMTP uses TLS from the first byte (implicit TLS); other ports upgrade with STARTTLS. */
const SMTPS_PORT = 465;

const DEFAULT_RESEND_API_URL = 'https://api.resend.com/emails';
const DEFAULT_BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';
const HTTP_TIMEOUT_MS = 10_000;

/** Maximum number of emails kept in the dev outbox (oldest are dropped first). */
export const EMAIL_OUTBOX_LIMIT = 100;

/**
 * Checks whether an env value still holds an example placeholder (e.g. "your-resend-api-key").
 * @param {string} value
 * @returns {boolean}
 */
function isPlaceholderValue(value) {
  const trimmed = value.trim();
  return /^your-/i.test(trimmed) || trimmed.includes('<') || trimmed.includes('>');
}

/**
 * Parses an email sender string ("Name <email@domain>" or "email@domain") into `{ email, name? }`.
 * @param {string} raw
 * @returns {{email: string, name?: string}}
 * @throws {Error} when missing or invalid
 */
export function parseEmailAddress(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('EMAIL_FROM must be a valid email address or "Name <email@domain>".');
  }
  const trimmed = raw.trim();
  const angleMatch = /^(.*)<([^<>]+)>$/.exec(trimmed);
  let name;
  let email;
  if (angleMatch) {
    name = angleMatch[1].trim().replace(/^["']|["']$/g, '').trim();
    email = angleMatch[2].trim();
  } else {
    email = trimmed;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(`EMAIL_FROM must contain a valid email address; got "${trimmed}".`);
  }
  if (isPlaceholderValue(email) || (name && isPlaceholderValue(name))) {
    throw new Error(`EMAIL_FROM cannot use placeholder values; got "${trimmed}".`);
  }
  return name ? { email, name } : { email };
}

/**
 * Validates an HTTPS email API endpoint URL (allows http:// outside production for local test stubs).
 * @param {string} rawUrl
 * @param {string} varName
 * @param {NodeJS.ProcessEnv} env
 * @returns {string}
 */
function validateApiUrl(rawUrl, varName, env) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`${varName} must be a valid URL; got "${rawUrl}".`);
  }
  const isProd = env.NODE_ENV === 'production';
  if (parsed.protocol !== 'https:' && (isProd || parsed.protocol !== 'http:')) {
    throw new Error(`${varName} must use https://${isProd ? ' in production' : ' or http://'}.`);
  }
  if (parsed.search || parsed.hash || parsed.username || parsed.password) {
    throw new Error(`${varName} must be a plain endpoint URL without query, fragment or credentials: "${rawUrl}".`);
  }
  return parsed.href;
}

/**
 * Validates and builds configuration for the Resend HTTPS API transport.
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @returns {{apiKey: string, from: string, apiUrl: string}}
 */
export function createResendConfig(env = process.env) {
  const missing = ['RESEND_API_KEY', 'EMAIL_FROM'].filter((key) => !env[key]?.trim());
  if (missing.length > 0) {
    throw new Error(`EMAIL_TRANSPORT=resend requires these environment variables: ${missing.join(', ')}.`);
  }
  const apiKey = env.RESEND_API_KEY.trim();
  if (isPlaceholderValue(apiKey)) {
    throw new Error('EMAIL_TRANSPORT=resend cannot use a placeholder value for RESEND_API_KEY.');
  }
  parseEmailAddress(env.EMAIL_FROM);
  const apiUrl = validateApiUrl(env.RESEND_API_URL?.trim() || DEFAULT_RESEND_API_URL, 'RESEND_API_URL', env);
  return { apiKey, from: env.EMAIL_FROM.trim(), apiUrl };
}

/**
 * Validates and builds configuration for the Brevo HTTPS API transport.
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @returns {{apiKey: string, sender: {email: string, name?: string}, apiUrl: string}}
 */
export function createBrevoConfig(env = process.env) {
  const missing = ['BREVO_API_KEY', 'EMAIL_FROM'].filter((key) => !env[key]?.trim());
  if (missing.length > 0) {
    throw new Error(`EMAIL_TRANSPORT=brevo requires these environment variables: ${missing.join(', ')}.`);
  }
  const apiKey = env.BREVO_API_KEY.trim();
  if (isPlaceholderValue(apiKey)) {
    throw new Error('EMAIL_TRANSPORT=brevo cannot use a placeholder value for BREVO_API_KEY.');
  }
  const sender = parseEmailAddress(env.EMAIL_FROM);
  const apiUrl = validateApiUrl(env.BREVO_API_URL?.trim() || DEFAULT_BREVO_API_URL, 'BREVO_API_URL', env);
  return { apiKey, sender, apiUrl };
}

/**
 * Sends a plain-text transactional email via Resend's HTTPS API.
 * @param {{apiKey: string, from: string, apiUrl: string}} config
 * @param {{to: string, subject: string, text: string}} message
 * @param {typeof fetch} [fetchImpl=fetch]
 * @returns {Promise<void>}
 */
export async function sendViaResend({ apiKey, from, apiUrl }, { to, subject, text }, fetchImpl = fetch) {
  const res = await fetchImpl(apiUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from, to: [to], subject, text }),
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Resend API responded with HTTP ${res.status}`);
  }
}

/**
 * Sends a plain-text transactional email via Brevo's HTTPS API.
 * @param {{apiKey: string, sender: {email: string, name?: string}, apiUrl: string}} config
 * @param {{to: string, subject: string, text: string}} message
 * @param {typeof fetch} [fetchImpl=fetch]
 * @returns {Promise<void>}
 */
export async function sendViaBrevo({ apiKey, sender, apiUrl }, { to, subject, text }, fetchImpl = fetch) {
  const res = await fetchImpl(apiUrl, {
    method: 'POST',
    headers: {
      'api-key': apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ sender, to: [{ email: to }], subject, textContent: text }),
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Brevo API responded with HTTP ${res.status}`);
  }
}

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
  if (nodeEnv === 'production' && CONTENT_EXPOSING_TRANSPORTS.includes(transport)) {
    throw new Error(
      `EMAIL_TRANSPORT="${transport}" is not allowed in production: it keeps email contents (verification and password reset links) in logs or memory.`,
    );
  }
  return transport;
}

/**
 * Builds the SMTP client from the SMTP_* variables and checks the connection in the background.
 * @returns {{client: import('nodemailer').Transporter, from: string}}
 * @throws {Error} if a required variable is missing or invalid, or a sandbox host is used in production
 */
function createSmtpClient() {
  const missing = REQUIRED_SMTP_VARS.filter((key) => !process.env[key]?.trim());
  if (missing.length) {
    throw new Error(`EMAIL_TRANSPORT=smtp requires these environment variables: ${missing.join(', ')}.`);
  }

  const host = process.env.SMTP_HOST.trim();
  const port = Number(process.env.SMTP_PORT.trim());
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`SMTP_PORT must be a valid port number; got "${process.env.SMTP_PORT}".`);
  }
  if (process.env.NODE_ENV === 'production' && SANDBOX_SMTP_HOSTS.includes(host.toLowerCase())) {
    throw new Error(
      `SMTP_HOST="${host}" is a testing sandbox: it captures emails instead of delivering them and cannot be used in production.`,
    );
  }

  const secure = port === SMTPS_PORT;
  const client = nodemailer.createTransport({
    host,
    port,
    secure, // 465 = TLS from the start; 587 / 2525 / 25 = STARTTLS
    requireTLS: !secure, // never send the credentials in plain text: fail if the server has no STARTTLS
    auth: { user: process.env.SMTP_USER.trim(), pass: process.env.SMTP_PASS },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });

  // Report bad credentials or an unreachable host at startup instead of on the first sign-up.
  client.verify()
    .then(() => console.info(`[email] SMTP connected to ${host}:${port}.`))
    .catch((err) => console.error(`[email] SMTP connection check failed for ${host}:${port}: ${err.message}`));

  return { client, from: process.env.EMAIL_FROM.trim() };
}

/**
 * Parses the optional EMAIL_DAILY_LIMIT env variable. Returns null when unset/blank.
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @returns {number|null}
 */
export function resolveDailyLimit(env = process.env) {
  const raw = env.EMAIL_DAILY_LIMIT?.trim();
  if (!raw) return null;
  const limit = Number(raw);
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error(`EMAIL_DAILY_LIMIT must be a positive integer; got "${raw}".`);
  }
  return limit;
}

/**
 * Tracks how many emails have been sent in the current UTC day and enforces an optional cap.
 * @param {number|null} limit
 * @param {() => Date} [nowFn]
 */
export function createDailyQuota(limit, nowFn = () => new Date()) {
  let day = '';
  let count = 0;

  const todayUtc = () => nowFn().toISOString().slice(0, 10);
  const syncDay = () => {
    const current = todayUtc();
    if (day !== current) {
      day = current;
      count = 0;
    }
  };

  return {
    consume() {
      if (!limit) return { allowed: true, count: 0, limit: null };
      syncDay();
      if (count >= limit) return { allowed: false, count, limit };
      count += 1;
      return { allowed: true, count, limit };
    },
    status() {
      if (!limit) return { day: todayUtc(), count: 0, limit: null };
      syncDay();
      return { day, count, limit };
    },
  };
}

const transport = resolveTransport();
const dailyLimit = resolveDailyLimit();
const dailyQuota = createDailyQuota(dailyLimit);
const smtp = transport === EmailTransport.SMTP ? createSmtpClient() : null;
const resend = transport === EmailTransport.RESEND ? createResendConfig() : null;
const brevo = transport === EmailTransport.BREVO ? createBrevoConfig() : null;

if (transport === EmailTransport.CONSOLE) {
  console.warn('[email] Development email transport: emails, including verification and reset links, are printed to the console. Never use it on a real server.');
} else if (transport === EmailTransport.DISABLED) {
  const reason = process.env.EMAIL_TRANSPORT?.trim()
    ? 'EMAIL_TRANSPORT=disabled'
    : 'EMAIL_TRANSPORT is not set and NODE_ENV is not "development" or "test"';
  console.warn(`[email] Email delivery is disabled (${reason}): verification and password reset emails will not be sent. Set EMAIL_TRANSPORT=resend, brevo, or smtp to send them.`);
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
 * Never rejects: callers (e.g. Better Auth) send emails without awaiting them, so a rejection would
 * become an unhandled promise rejection and stop the server (utils/lifecycle.js). Failures are logged
 * without the email contents.
 * @param {{to: string, subject: string, text: string}} message
 * @returns {Promise<void>}
 */
async function deliver({ to, subject, text }) {
  if (transport === EmailTransport.DISABLED) {
    console.error(`[email] Email delivery is disabled: "${subject}" was not sent.`);
    return;
  }

  if (!dailyQuota.consume().allowed) {
    console.error(`[email] Daily email limit (${dailyLimit}) reached: "${subject}" was not sent.`);
    return;
  }

  if (transport === EmailTransport.RESEND) {
    try {
      await sendViaResend(resend, { to, subject, text });
    } catch (err) {
      console.error(`[email] Failed to send "${subject}": ${err.message}`);
    }
    return;
  }

  if (transport === EmailTransport.BREVO) {
    try {
      await sendViaBrevo(brevo, { to, subject, text });
    } catch (err) {
      console.error(`[email] Failed to send "${subject}": ${err.message}`);
    }
    return;
  }

  if (transport === EmailTransport.SMTP) {
    try {
      await smtp.client.sendMail({ from: smtp.from, to, subject, text });
    } catch (err) {
      console.error(`[email] Failed to send "${subject}": ${err.message}`);
    }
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
 * Current UTC-day email count and configured daily cap (if any).
 * @returns {{day: string, count: number, limit: number|null}}
 */
export function getEmailDailyUsage() {
  return dailyQuota.status();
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
 * Sent when someone signs up with an email that already has an account still waiting for email
 * verification. The pending account is never replaced (that would let anyone cancel someone else's
 * sign-up), and this email never carries a verification link: verifying would activate the pending
 * account with whatever password its creator chose. The inbox owner either finishes their own
 * sign-up, or claims the address with a password reset (sets their password, verifies the email
 * and logs out every session). An abandoned pending account is deleted after 24 hours anyway.
 * @param {{to: string}} data
 * @returns {Promise<void>}
 */
export function sendPendingSignUpNotice({ to }) {
  return deliver({
    to,
    subject: 'Pending sign-up with your email - panhgyrtzhs.gr',
    text: 'Someone tried to create a panhgyrtzhs.gr account with your email address, but an account with this address is already waiting for its email to be verified, so nothing was changed.\n\nIf you started that sign-up yourself, open the verification email we sent you then, or ask for a new one with "Resend verification email".\n\nIf you do NOT remember creating it, do not verify it: use "Forgot password" instead. Choosing your own password makes the account yours, confirms this email address and logs out everyone else. If you do nothing, the unverified account is deleted automatically within 24 hours.',
  });
}

/**
 * Step 1 of an email change: asks the CURRENT address to approve the change. Only after this
 * approval is a link sent to the new address, so a stolen session alone cannot move the account
 * to an inbox the attacker controls.
 * @param {{to: string, username: string, newEmail: string, url: string}} data
 * @returns {Promise<void>}
 */
export function sendEmailChangeConfirmation({ to, username, newEmail, url }) {
  return deliver({
    to,
    subject: 'Approve your email change - panhgyrtzhs.gr',
    text: `Hello ${username},\n\nSomeone signed in to your panhgyrtzhs.gr account asked to change its email address to:\n${newEmail}\n\nIf this was you, approve the change with this link:\n${url}\n\nWe will then send a last link to the new address. The link expires in 1 hour. If this was NOT you, do not click the link and change your password now: someone may have access to your account.`,
  });
}

/**
 * Step 2 of an email change: proves control of the NEW address. Opening the link completes the change.
 * @param {{to: string, username: string, url: string}} data
 * @returns {Promise<void>}
 */
export function sendEmailChangeVerification({ to, username, url }) {
  return deliver({
    to,
    subject: 'Confirm your new email address - panhgyrtzhs.gr',
    text: `Hello ${username},\n\nOpen this link to make this address the email of your panhgyrtzhs.gr account:\n${url}\n\nThe link expires in 1 hour. If you did not ask for this, ignore this email; nothing will change.`,
  });
}

/**
 * Tells the account owner that the password was changed while logged in (all other sessions were
 * logged out), so an unexpected change is noticed.
 * @param {{to: string, username: string}} data
 * @returns {Promise<void>}
 */
export function sendPasswordChangedNotice({ to, username }) {
  return deliver({
    to,
    subject: 'Your password was changed - panhgyrtzhs.gr',
    text: `Hello ${username},\n\nThe password of your panhgyrtzhs.gr account was just changed, and every other device was logged out. If this was you, no action is needed. If it was NOT you, use "Forgot password" right away to choose a new password.`,
  });
}

/**
 * Confirms to the former owner that their account was deleted.
 * @param {{to: string, username: string}} data
 * @returns {Promise<void>}
 */
export function sendAccountDeletedNotice({ to, username }) {
  return deliver({
    to,
    subject: 'Your account was deleted - panhgyrtzhs.gr',
    text: `Hello ${username},\n\nYour panhgyrtzhs.gr account was deleted and you were logged out everywhere. Your email address and username are free again. If you did not do this, contact the panhgyrtzhs.gr team right away.`,
  });
}

/**
 * Tells a user that an admin suspended (banned) their account; they were logged out everywhere.
 * @param {{to: string, username: string}} data
 * @returns {Promise<void>}
 */
export function sendAccountBannedNotice({ to, username }) {
  return deliver({
    to,
    subject: 'Your account was suspended - panhgyrtzhs.gr',
    text: `Hello ${username},\n\nAn administrator suspended your panhgyrtzhs.gr account. You were logged out on every device and cannot log in while the suspension lasts. If you think this is a mistake, contact the panhgyrtzhs.gr team.`,
  });
}

/**
 * Tells a user that an admin lifted the suspension of their account.
 * @param {{to: string, username: string}} data
 * @returns {Promise<void>}
 */
export function sendAccountUnbannedNotice({ to, username }) {
  return deliver({
    to,
    subject: 'Your account is active again - panhgyrtzhs.gr',
    text: `Hello ${username},\n\nThe suspension of your panhgyrtzhs.gr account was lifted. You can log in again.`,
  });
}

/**
 * Tells an applicant that their provider registration was approved. Includes the username that was
 * generated for them at sign-up, since they never chose one.
 * @param {{to: string, username: string, displayName: string}} data
 * @returns {Promise<void>}
 */
export function sendProviderApprovedNotice({ to, username, displayName }) {
  return deliver({
    to,
    subject: 'Your provider account was approved - panhgyrtzhs.gr',
    text: `Hello ${displayName},\n\nYour provider registration on panhgyrtzhs.gr was approved. You can now publish events.\n\nLog in with your email address or with your username: ${username}\n\nAfter logging in you land on your provider page.`,
  });
}

/**
 * Tells an applicant that their provider registration was rejected, with the admin's reason.
 * The account stays a normal user account.
 * @param {{to: string, displayName: string, adminNote: string}} data
 * @returns {Promise<void>}
 */
export function sendProviderRejectedNotice({ to, displayName, adminNote }) {
  return deliver({
    to,
    subject: 'Your provider registration was not approved - panhgyrtzhs.gr',
    text: `Hello ${displayName},\n\nYour provider registration on panhgyrtzhs.gr was not approved. The reason given by the administrator:\n\n${adminNote}\n\nYour account stays active as a normal user account.`,
  });
}

/**
 * Returns the emails captured in the dev outbox, oldest first. Always empty with the `smtp` and
 * `disabled` transports, which are the only ones allowed in production.
 * @returns {OutgoingEmail[]}
 */
export function getDevOutbox() {
  return [...devOutbox];
}
