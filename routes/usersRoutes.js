import { Router } from 'express';
import * as authController from '../controllers/authController.js';
import * as usersController from '../controllers/usersController.js';
import * as accountController from '../controllers/accountController.js';
import * as providerRegistrationController from '../controllers/providerRegistrationController.js';
import { validate, requireExactlyOne, rejectUnknownFields, requireAtLeastOne } from '../middleware/validation.js';
import {
  loginLimiter,
  loginAccountLimiter,
  signupLimiter,
  emailRequestLimiter,
  emailRecipientLimiter,
  tokenLimiter,
  passwordCheckLimiter,
  emailChangeLimiter,
} from '../middleware/security.js';
import { requireAuth, requireSelf, requireSelfOrAdmin, methodNotAllowed } from '../middleware/auth.js';
import {
  isHttpsUrl,
  isNonEmptyString,
  isPhone,
  isTextUpTo,
  isValidEmail,
  isValidPassword,
  isValidUsername,
} from '../utils/validators.js';
import { AuthRules, ProviderRegistrationRules } from '../config/constants.js';

/**
 * Users/auth router — role B
 * (signup, email verification, resending the verification email, login by email or username,
 * logout, the user's page, account update/deletion, session management and email change
 * implemented; admin user moderation to come).
 */
const router = Router();

/**
 * POST /login — { email, password } OR { username, password } (exactly one identifier).
 * Every rejection (unknown account, wrong password, unverified email, banned account) returns the
 * same 401 INVALID_CREDENTIALS message. Success redirects with 303 to the role's landing page.
 * The password is only checked for type/length here (a too-short password is just a wrong one).
 */
router.post(
  '/login',
  loginLimiter,
  rejectUnknownFields('body', ['email', 'username', 'password']),
  requireExactlyOne('body', ['email', 'username']),
  validate('body', {
    email: { required: false, validator: isValidEmail, message: 'A valid email address is required.' },
    // Surrounding whitespace is tolerated (and trimmed by the service), like for email.
    username: {
      required: false,
      validator: (value) => typeof value === 'string' && isValidUsername(value.trim()),
      message: 'A valid username is required.',
    },
    password: {
      required: true,
      validator: (value) => typeof value === 'string' && value.length <= AuthRules.PASSWORD_MAX_LENGTH,
      message: 'A password is required.',
    },
  }),
  loginAccountLimiter,
  authController.login,
);
router.all('/login', methodNotAllowed('POST'));

/**
 * Password reset by email (also how an inbox owner reclaims an account someone else registered
 * with their email). The request step is limited per IP and per target email (emailRequestLimiter +
 * emailRecipientLimiter); the link check and confirm steps use tokenLimiter. The request step never
 * reveals whether the email exists.
 */
router.post(
  '/password-reset',
  emailRequestLimiter,
  rejectUnknownFields('body', ['email']),
  validate('body', {
    email: { required: true, validator: isValidEmail, message: 'A valid email address is required.' },
  }),
  emailRecipientLimiter,
  authController.requestPasswordReset,
);

router.get(
  '/password-reset',
  tokenLimiter,
  validate('query', {
    token: { required: true, validator: isNonEmptyString, message: 'A reset token is required.' },
  }),
  authController.checkPasswordResetToken,
);

router.post(
  '/password-reset/confirm',
  tokenLimiter,
  rejectUnknownFields('body', ['token', 'newPassword']),
  validate('body', {
    token: { required: true, validator: isNonEmptyString, message: 'A reset token is required.' },
    newPassword: {
      required: true,
      validator: isValidPassword,
      message: `Password must be ${AuthRules.PASSWORD_MIN_LENGTH}-${AuthRules.PASSWORD_MAX_LENGTH} characters long.`,
    },
  }),
  authController.resetPassword,
);
router.all('/password-reset', methodNotAllowed('GET', 'HEAD', 'POST'));
router.all('/password-reset/confirm', methodNotAllowed('POST'));

/**
 * POST /logout — ends the current session and clears the cookie. Idempotent: 200 even without a session.
 * Deliberately has no auth limiter (only the global apiLimiter): logging out must always be possible.
 */
router.post('/logout', authController.logout);
router.all('/logout', methodNotAllowed('POST'));

/** A password field: a string of at most the maximum length (a wrong one is just a wrong password). */
const passwordField = (value) => typeof value === 'string' && value.length <= AuthRules.PASSWORD_MAX_LENGTH;

const NEW_PASSWORD_MESSAGE = `Password must be ${AuthRules.PASSWORD_MIN_LENGTH}-${AuthRules.PASSWORD_MAX_LENGTH} characters long.`;
const USERNAME_MESSAGE = `Username must be ${AuthRules.USERNAME_MIN_LENGTH}-${AuthRules.USERNAME_MAX_LENGTH} characters and contain only letters, digits, "_" or ".".`;

/** Fields accepted by PUT /users/:username (the names of the API spec). */
const ACCOUNT_UPDATE_FIELDS = ['new_username', 'new_email', 'new_password'];

/**
 * /users/:username — the logged-in user's own page and account.
 * Closed to the public for EVERY HTTP method: the authentication gate runs first via router.all
 * (GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS...), so without a valid Better Auth session the
 * answer is always 401.
 *   GET/HEAD - the user's page (profile): the owner or an admin
 *   PUT      - account update (username, email, password): the OWNER only
 *   DELETE   - account deletion: the OWNER only
 *   anything else - 405
 * PUT and DELETE use requireSelf (admins are not exempt): Better Auth applies these changes to the
 * account of the current session, so an admin on someone else's URL would change their own account.
 * Register any new method on this path BEFORE the 405 handler.
 */
router.all('/users/:username', requireAuth, requireSelfOrAdmin('username', { field: 'username' }));
router.get('/users/:username', usersController.getUserProfile);
router.put(
  '/users/:username',
  requireSelf(),
  passwordCheckLimiter,
  emailChangeLimiter,
  rejectUnknownFields('body', [...ACCOUNT_UPDATE_FIELDS, 'current_password']),
  requireAtLeastOne('body', ACCOUNT_UPDATE_FIELDS),
  validate('body', {
    new_username: { required: false, validator: isValidUsername, message: USERNAME_MESSAGE },
    new_email: { required: false, validator: isValidEmail, message: 'A valid email address is required.' },
    new_password: { required: false, validator: isValidPassword, message: NEW_PASSWORD_MESSAGE },
    current_password: { required: false, validator: passwordField, message: '"current_password" must be a string.' },
  }),
  accountController.updateAccount,
);
router.delete(
  '/users/:username',
  requireSelf(),
  passwordCheckLimiter,
  rejectUnknownFields('body', ['current_password']),
  validate('body', {
    current_password: { required: true, validator: passwordField, message: 'Your current password is required to delete the account.' },
  }),
  accountController.deleteAccount,
);
router.all('/users/:username', methodNotAllowed('GET', 'HEAD', 'PUT', 'DELETE'));

/**
 * /users/:username/sessions — the owner's active sessions (devices). Owner only, every method.
 *   GET    - list them (the current one is marked; session tokens are never returned)
 *   DELETE - log out every OTHER device (this one stays logged in)
 */
router.all('/users/:username/sessions', requireAuth, requireSelf());
router.get('/users/:username/sessions', accountController.listSessions);
router.delete('/users/:username/sessions', accountController.revokeOtherSessions);
router.all('/users/:username/sessions', methodNotAllowed('GET', 'HEAD', 'DELETE'));

/** DELETE /users/:username/sessions/:sessionid — log out one other device. Owner only. */
router.all('/users/:username/sessions/:sessionid', requireAuth, requireSelf());
router.delete(
  '/users/:username/sessions/:sessionid',
  validate('params', {
    sessionid: { required: true, validator: isTextUpTo(100), message: 'A valid session id is required.' },
  }),
  accountController.revokeSession,
);
router.all('/users/:username/sessions/:sessionid', methodNotAllowed('DELETE'));

/** The body of the link confirmations: { token } and nothing else. */
const tokenBody = (message) => [
  rejectUnknownFields('body', ['token']),
  validate('body', { token: { required: true, validator: isNonEmptyString, message } }),
];

/**
 * POST /email-change { token } — completes one step of an email change: first the approval link sent
 * to the current address, then the confirmation link sent to the new address. The email links open
 * the frontend's /email-change page, which sends this POST when the user clicks Confirm. It changes
 * state, so it is a POST (origin-checked against CSRF; a GET could be fired by mail scanners or
 * other sites). Public (the link may be opened on another device), rate limited like the other links.
 */
router.post(
  '/email-change',
  tokenLimiter,
  ...tokenBody('An email change token is required.'),
  accountController.confirmEmailChange,
);
router.all('/email-change', methodNotAllowed('POST'));

/**
 * POST /usersignup — { username, email, password }. Same 201 response whether or not the email is
 * registered (verified or pending); an existing account is never replaced. Sends an email to the
 * target address either way, so it is limited per IP (signupLimiter) AND per target email
 * (emailRecipientLimiter, after the validation so the email is a valid string).
 */
router.post(
  '/usersignup',
  signupLimiter,
  rejectUnknownFields('body', ['username', 'email', 'password']),
  validate('body', {
    username: {
      required: true,
      validator: isValidUsername,
      message: `Username must be ${AuthRules.USERNAME_MIN_LENGTH}-${AuthRules.USERNAME_MAX_LENGTH} characters and contain only letters, digits, "_" or ".".`,
    },
    email: { required: true, validator: isValidEmail, message: 'A valid email address is required.' },
    password: {
      required: true,
      validator: isValidPassword,
      message: `Password must be ${AuthRules.PASSWORD_MIN_LENGTH}-${AuthRules.PASSWORD_MAX_LENGTH} characters long.`,
    },
  }),
  emailRecipientLimiter,
  authController.signUp,
);

/**
 * POST /providersignup — a guest applies as a provider (services/providerRegistrationService.js).
 * Creates a normal account (role USER, username generated from the organization) plus a PENDING
 * registration request for the admins. Same response whether or not the email is registered.
 * Shares the sign-up rate limit with POST /usersignup, and is limited per target email
 * (emailRecipientLimiter) like every route that sends an email. An existing account with this
 * email (verified or pending) is never replaced, so its pending request is never withdrawn.
 */
const PROVIDER_SIGNUP_FIELDS = ['fullName', 'organization', 'email', 'phone', 'area', 'password', 'verificationFiles'];
const { FULL_NAME_MAX_LENGTH, ORGANIZATION_MAX_LENGTH, AREA_MAX_LENGTH, MAX_VERIFICATION_FILES } = ProviderRegistrationRules;
router.post(
  '/providersignup',
  signupLimiter,
  rejectUnknownFields('body', PROVIDER_SIGNUP_FIELDS),
  validate('body', {
    fullName: { required: true, validator: isTextUpTo(FULL_NAME_MAX_LENGTH), message: `fullName is required (at most ${FULL_NAME_MAX_LENGTH} characters).` },
    organization: {
      required: true,
      validator: isTextUpTo(ORGANIZATION_MAX_LENGTH),
      message: `organization is required (at most ${ORGANIZATION_MAX_LENGTH} characters).`,
    },
    email: { required: true, validator: isValidEmail, message: 'A valid email address is required.' },
    phone: { required: true, validator: isPhone, message: 'A valid phone number is required.' },
    area: { required: true, validator: isTextUpTo(AREA_MAX_LENGTH), message: `area is required (at most ${AREA_MAX_LENGTH} characters).` },
    password: {
      required: true,
      validator: isValidPassword,
      message: `Password must be ${AuthRules.PASSWORD_MIN_LENGTH}-${AuthRules.PASSWORD_MAX_LENGTH} characters long.`,
    },
    verificationFiles: {
      required: true,
      validator: (value) =>
        Array.isArray(value) && value.length >= 1 && value.length <= MAX_VERIFICATION_FILES && value.every(isHttpsUrl),
      message: `verificationFiles must list 1-${MAX_VERIFICATION_FILES} https:// links to the verification documents.`,
    },
  }),
  emailRecipientLimiter,
  providerRegistrationController.providerSignup,
);

// Only POST (the sign-up above) lives on /usersignup: the old GET /usersignup?token= link is gone.
router.all('/usersignup', methodNotAllowed('POST'));

/**
 * POST /usersignup/verify { token } — verifies the email address of a new account. The verification
 * email links to the frontend's /verify-email page, which sends this POST when the user clicks
 * Confirm (a POST, never a GET: it changes state). Rate limited like the other links.
 */
router.post(
  '/usersignup/verify',
  tokenLimiter,
  ...tokenBody('A verification token is required.'),
  authController.verifyEmail,
);
router.all('/usersignup/verify', methodNotAllowed('POST'));

router.post(
  '/usersignup/resend-verification',
  emailRequestLimiter,
  rejectUnknownFields('body', ['email']),
  validate('body', {
    email: { required: true, validator: isValidEmail, message: 'A valid email address is required.' },
  }),
  emailRecipientLimiter,
  authController.resendVerificationEmail,
);
router.all('/usersignup/resend-verification', methodNotAllowed('POST'));

export default router;
