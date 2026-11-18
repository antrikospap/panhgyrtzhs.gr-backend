import { asyncHandler } from '../utils/helpers.js';
import { successResponse } from '../utils/responses.js';
import * as usersService from '../services/usersService.js';

/** GET /users/{username} — the logged-in user's own page (private, never cached). */
export const getUserProfile = asyncHandler(async (req, res) => {
  const profile = usersService.getUserProfile(req.params.username);
  res.set('Cache-Control', 'no-store');
  res.status(200).json(successResponse(profile));
});
