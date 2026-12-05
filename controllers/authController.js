import { asyncHandler } from '../utils/helpers.js';
import { successResponse } from '../utils/responses.js';
import * as authService from '../services/authService.js';

/**
 * POST /login — log in with email + password or username + password.
 * Success: sets the session cookie and redirects with 303 See Other to the role's landing page,
 * so the client follows with GET (USER: /users/{username}, PROVIDER: /providers/{providerid},
 * ADMIN: /admin). The JSON body repeats the target for clients that don't follow redirects.
 * Failure: 401 INVALID_CREDENTIALS with the standard message (handled by the error handler).
 */
export const login = asyncHandler(async (req, res) => {
  const { email, username, password } = req.body;
  const { user, setCookies, redirectTo } = await authService.login({ email, username, password }, req.headers);

  for (const cookie of setCookies) res.append('Set-Cookie', cookie);
  res.set('Cache-Control', 'no-store');
  res
    .status(303)
    .location(redirectTo)
    .json(successResponse({ username: user.username, role: user.role, redirectTo }, 'Login successful.'));
});

/** POST /password-reset — email a reset link (same response whether or not the email exists). */
export const requestPasswordReset = asyncHandler(async (req, res) => {
  const result = await authService.requestPasswordReset(req.body.email, req.headers);
  res
    .status(200)
    .json(successResponse(result, 'If an account with this email exists, a password reset link has been sent.'));
});

/** GET /password-reset?token=... — check that a reset link is still valid. */
export const checkPasswordResetToken = asyncHandler(async (req, res) => {
  const result = await authService.checkPasswordResetToken(req.query.token);
  res.set('Cache-Control', 'no-store');
  res.status(200).json(successResponse(result, 'The reset link is valid. Choose a new password.'));
});

/** POST /password-reset/confirm — set the new password; logs out every existing session. */
export const resetPassword = asyncHandler(async (req, res) => {
  const { token, newPassword } = req.body;
  const result = await authService.resetPassword({ token, newPassword }, req.headers);
  res.status(200).json(successResponse(result, 'Password updated. All sessions were logged out. You can now log in.'));
});

/** POST /logout — end the current session and clear the session cookie (idempotent). */
export const logout = asyncHandler(async (req, res) => {
  const { setCookies } = await authService.logout(req.headers);
  for (const cookie of setCookies) res.append('Set-Cookie', cookie);
  res.set('Cache-Control', 'no-store');
  res.status(200).json(successResponse(null, 'Logged out.'));
});

/** POST /usersignup — register with username, email and password; sends a verification email. */
export const signUp = asyncHandler(async (req, res) => {
  const { username, email, password } = req.body;
  const result = await authService.signUp({ username, email, password }, req.headers);
  res
    .status(201)
    .json(successResponse(result, 'Sign-up received. Check your email for a link to verify your account.'));
});

/** POST /usersignup/resend-verification — send a new verification link (same response for any email). */
export const resendVerificationEmail = asyncHandler(async (req, res) => {
  const result = await authService.resendVerificationEmail(req.body.email, req.headers);
  res
    .status(200)
    .json(
      successResponse(
        result,
        'If an account with this email exists and is not verified yet, a new verification link has been sent.',
      ),
    );
});

/** POST /usersignup/verify { token } — verify the email address (sent by the frontend's /verify-email page). */
export const verifyEmail = asyncHandler(async (req, res) => {
  const result = await authService.verifyEmail(req.body.token, req.headers);
  res.set('Cache-Control', 'no-store');
  res.status(200).json(successResponse(result, 'Email verified. You can now log in.'));
});
