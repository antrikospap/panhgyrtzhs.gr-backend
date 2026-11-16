import { asyncHandler } from '../utils/helpers.js';
import { successResponse } from '../utils/responses.js';
import * as usersService from '../services/usersService.js';

/**
 * GET /providers/{providerid} — provider landing page after login.
 * PLACEHOLDER: returns the provider's profile until the provider dashboard is built.
 */
export const getProviderHome = asyncHandler(async (req, res) => {
  const profile = usersService.getUserProfileById(Number(req.params.providerid));
  res.set('Cache-Control', 'no-store');
  res.status(200).json(successResponse({ placeholder: true, profile }, 'Provider home page (placeholder).'));
});
