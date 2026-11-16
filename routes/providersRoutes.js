import { Router } from 'express';
import * as eventDeletionController from '../controllers/eventDeletionController.js';
import * as providersController from '../controllers/providersController.js';
import { validate } from '../middleware/validation.js';
import { requireAuth, requireRole, requireSelfOrAdmin, methodNotAllowed } from '../middleware/auth.js';
import { isPositiveIntegerString, isTextUpTo } from '../utils/validators.js';
import { DeletionRequestRules, UserRole } from '../config/constants.js';

/**
 * Providers router — role D
 * (event deletion and deletion requests implemented; event create/update, subscriptions and
 * registration requests to come).
 *
 * Every provider route requires a session of the provider named in :providerid (or an admin).
 */
const router = Router();

const providerOnly = [requireAuth, requireRole(UserRole.PROVIDER, UserRole.ADMIN), requireSelfOrAdmin('providerid')];

const idParam = (name) => ({
  [name]: { required: true, validator: isPositiveIntegerString, message: `"${name}" must be a positive integer.` },
});

/**
 * /providers/:providerid — provider landing page after login (PLACEHOLDER).
 * Closed to the public for every HTTP method; only that provider (or an admin) may open it.
 * The (\d+) constraint keeps literal paths such as /providers/registration-requests from matching.
 */
const PROVIDER_HOME = '/providers/:providerid(\\d+)';
router.all(PROVIDER_HOME, ...providerOnly);
router.get(PROVIDER_HOME, providersController.getProviderHome);
router.all(PROVIDER_HOME, methodNotAllowed('GET', 'HEAD'));

router.delete(
  '/providers/:providerid/events/:eventid',
  ...providerOnly,
  validate('params', { ...idParam('providerid'), ...idParam('eventid') }),
  eventDeletionController.deleteProviderEvent,
);

router.post(
  '/providers/:providerid/events/:eventid/deletion-requests',
  ...providerOnly,
  validate('params', { ...idParam('providerid'), ...idParam('eventid') }),
  validate('body', {
    reason: {
      required: true,
      validator: isTextUpTo(DeletionRequestRules.REASON_MAX_LENGTH),
      message: `A reason of at most ${DeletionRequestRules.REASON_MAX_LENGTH} characters is required.`,
    },
  }),
  eventDeletionController.requestEventDeletion,
);

router.get(
  '/providers/:providerid/deletion-requests',
  ...providerOnly,
  validate('params', idParam('providerid')),
  eventDeletionController.listProviderDeletionRequests,
);

export default router;
