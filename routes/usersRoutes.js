import { Router } from 'express';
import * as authController from '../controllers/authController.js';
import * as usersController from '../controllers/usersController.js';
import { validate, requireExactlyOne } from '../middleware/validation.js';
import { authLimiter } from '../middleware/security.js';
import { requireAuth, requireSelfOrAdmin, methodNotAllowed } from '../middleware/auth.js';
import { isNonEmptyString, isValidEmail, isValidPassword, isValidUsername } from '../utils/validators.js';
import { notImplemented } from '../utils/helpers.js';
import { AuthRules } from '../config/constants.js';

/**
 * Users/auth router — role B
 * (signup, email verification, resending the verification email, login by email or username,
 * logout and the user's page implemented; account update/delete are placeholders (501);
 * admin user moderation to come).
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
  authLimiter,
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
  authController.login,
);

/**
 * Password reset by email (also how an inbox owner reclaims an account someone else registered
 * with their email). All rate limited; the request step never reveals whether the email exists.
 */
router.post(
  '/password-reset',
  authLimiter,
  validate('body', {
    email: { required: true, validator: isValidEmail, message: 'A valid email address is required.' },
  }),
  authController.requestPasswordReset,
);

router.get(
  '/password-reset',
  authLimiter,
  validate('query', {
    token: { required: true, validator: isNonEmptyString, message: 'A reset token is required.' },
  }),
  authController.checkPasswordResetToken,
);

router.post(
  '/password-reset/confirm',
  authLimiter,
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

/** POST /logout — ends the current session and clears the cookie. Idempotent: 200 even without a session. */
router.post('/logout', authLimiter, authController.logout);

/**
 * /users/:username — the logged-in user's own page and account.
 * Closed to the public for EVERY HTTP method: the authentication gate runs first via router.all
 * (GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS...), so without a valid Better Auth session the
 * answer is always 401. Only the account owner (or an admin) may access it.
 *   GET/HEAD    - the user's page (profile)
 *   PUT/DELETE  - account update / deletion: PLACEHOLDERS (501) until implemented
 *   anything else - 405
 * Register any new method on this path BEFORE the 405 handler.
 */
router.all('/users/:username', requireAuth, requireSelfOrAdmin('username', { field: 'username' }));
router.get('/users/:username', usersController.getUserProfile);
router.put('/users/:username', notImplemented('Account update'));
router.delete('/users/:username', notImplemented('Account deletion'));
router.all('/users/:username', methodNotAllowed('GET', 'HEAD', 'PUT', 'DELETE'));

router.post(
  '/usersignup',
  authLimiter,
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
  authController.signUp,
);

router.get(
  '/usersignup',
  authLimiter,
  validate('query', {
    token: { required: true, validator: isNonEmptyString, message: 'A verification token is required.' },
  }),
  authController.verifyEmail,
);

router.post(
  '/usersignup/resend-verification',
  authLimiter,
  validate('body', {
    email: { required: true, validator: isValidEmail, message: 'A valid email address is required.' },
  }),
  authController.resendVerificationEmail,
);

export default router;
