import { asyncHandler } from '../utils/helpers.js';
import { successResponse } from '../utils/responses.js';
import * as usersService from '../services/usersService.js';

/**
 * GET /admin — admin landing page after login.
 * PLACEHOLDER: returns the admin's profile until the admin dashboard is built.
 */
export const getAdminHome = asyncHandler(async (req, res) => {
  const profile = usersService.getUserProfileById(req.user.id);
  res.set('Cache-Control', 'no-store');
  res.status(200).json(successResponse({ placeholder: true, profile }, 'Admin home page (placeholder).'));
});
