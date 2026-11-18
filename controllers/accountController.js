import { asyncHandler } from '../utils/helpers.js';
import { successResponse } from '../utils/responses.js';
import * as accountService from '../services/accountService.js';

/**
 * Account self-service (the AccountSettingsController of the API spec): account update and deletion,
 * session management, and the email-change link. Every response sets Cache-Control: no-store
 * (protected routes already do through requireAuth; the public email-change link does it here).
 */

/** Appends the Set-Cookie headers returned by Better Auth to the response. */
function forwardCookies(res, setCookies) {
  for (const cookie of setCookies) res.append('Set-Cookie', cookie);
}

/** Builds the human-readable summary of an account update. */
function updateMessage({ usernameChanged, emailChangeRequested, passwordChanged }) {
  const parts = [];
  if (usernameChanged) parts.push('Username updated.');
  if (passwordChanged) parts.push('Password changed. All other devices were logged out.');
  if (emailChangeRequested) {
    parts.push('To change your email, open the link we sent to your CURRENT email address, then the link sent to the new one.');
  }
  return parts.join(' ');
}

/**
 * PUT /users/{username} — any subset of { new_username, new_email, new_password }, plus
 * current_password for an email or password change.
 */
export const updateAccount = asyncHandler(async (req, res) => {
  const { new_username: newUsername, new_email: newEmail, new_password: newPassword, current_password: currentPassword } = req.body;
  const result = await accountService.updateAccount(req.user, { newUsername, newEmail, newPassword, currentPassword }, req.headers);

  forwardCookies(res, result.setCookies);
  const { profile, usernameChanged, emailChangeRequested, passwordChanged } = result;
  const accountUrl = `/users/${encodeURIComponent(profile.username)}`;
  if (usernameChanged) res.location(accountUrl);
  res.status(200).json(
    successResponse(
      { ...profile, accountUrl, changes: { usernameChanged, emailChangeRequested, passwordChanged } },
      updateMessage(result),
    ),
  );
});

/** DELETE /users/{username} — { current_password }; deletes the account and clears the session cookie. */
export const deleteAccount = asyncHandler(async (req, res) => {
  const { setCookies } = await accountService.deleteAccount(req.user, req.body.current_password, req.headers);
  forwardCookies(res, setCookies);
  res.status(200).json(successResponse(null, 'Account deleted. You were logged out on every device.'));
});

/** GET /email-change?token=... — the approval link (current inbox) or the confirmation link (new inbox). */
export const confirmEmailChange = asyncHandler(async (req, res) => {
  const { step, newEmail, setCookies } = await accountService.confirmEmailChange(req.query.token, req.headers);
  forwardCookies(res, setCookies);
  res.set('Cache-Control', 'no-store');
  const message =
    step === 'approved'
      ? `Change approved. Open the link we sent to ${newEmail} to finish it.`
      : 'Email address changed. Use the new address to log in.';
  res.status(200).json(successResponse({ step, newEmail, emailChanged: step === 'changed' }, message));
});

/** GET /users/{username}/sessions — the user's active sessions (devices). */
export const listSessions = asyncHandler(async (req, res) => {
  const sessions = await accountService.listSessions(req.user, req.session.id);
  res.status(200).json(successResponse(sessions));
});

/** DELETE /users/{username}/sessions — log out every other device. */
export const revokeOtherSessions = asyncHandler(async (req, res) => {
  const result = await accountService.revokeOtherSessions(req.user, req.session.id);
  res.status(200).json(successResponse(result, 'All other devices were logged out.'));
});

/** DELETE /users/{username}/sessions/{sessionid} — log out one other device. */
export const revokeSession = asyncHandler(async (req, res) => {
  const result = await accountService.revokeSession(req.user, req.session.id, req.params.sessionid);
  res.status(200).json(successResponse(result, 'That device was logged out.'));
});
