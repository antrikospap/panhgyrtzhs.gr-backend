import { asyncHandler } from '../utils/helpers.js';
import { successResponse } from '../utils/responses.js';
import * as usersService from '../services/usersService.js';
import * as accountModerationService from '../services/accountModerationService.js';

/**
 * GET /admin — admin landing page after login.
 * PLACEHOLDER: returns the admin's profile until the admin dashboard is built.
 */
export const getAdminHome = asyncHandler(async (req, res) => {
  const profile = usersService.getUserProfileById(req.user.id);
  res.set('Cache-Control', 'no-store');
  res.status(200).json(successResponse({ placeholder: true, profile }, 'Admin home page (placeholder).'));
});

/** GET /users — every account (admin), with optional role / isBanned / search filters. */
export const listUsers = asyncHandler(async (req, res) => {
  const { role, isBanned, search } = req.query;
  const users = await accountModerationService.listUsers({
    role,
    isBanned: isBanned === undefined ? undefined : isBanned === 'true',
    search,
  });
  res.status(200).json(successResponse(users));
});

/** PUT /users/{userid}/status — ban or unban an account (admin). */
export const updateUserStatus = asyncHandler(async (req, res) => {
  const result = await accountModerationService.setUserBanStatus(Number(req.params.userid), req.body.isBanned, req.user);
  let message;
  if (!result.changed) message = result.isBanned ? 'The account was already banned.' : 'The account was not banned.';
  else message = result.isBanned ? 'Account banned. All its sessions were logged out.' : 'Account unbanned.';
  res.status(200).json(successResponse(result, message));
});
