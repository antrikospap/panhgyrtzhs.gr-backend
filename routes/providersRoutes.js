import { Router } from 'express';
import * as eventDeletionController from '../controllers/eventDeletionController.js';
import * as providersController from '../controllers/providersController.js';
import * as providerRegistrationController from '../controllers/providerRegistrationController.js';
import { rejectUnknownFields, validate } from '../middleware/validation.js';
import { requireAuth, requireRole, requireSelfOrAdmin, methodNotAllowed } from '../middleware/auth.js';
import { isPositiveIntegerString, isTextUpTo, isValidEnumValue } from '../utils/validators.js';
import { ApprovalStatus, DeletionRequestRules, ProviderRegistrationRules, UserRole } from '../config/constants.js';

/**
 * Providers router — role D
 * (event deletion, deletion requests and the admin review of provider registration requests
 * implemented; event create/update and subscriptions to come).
 *
 * Every provider route requires a session of the provider named in :providerid (or an admin).
 */
const router = Router();

const providerOnly = [requireAuth, requireRole(UserRole.PROVIDER, UserRole.ADMIN), requireSelfOrAdmin('providerid')];

const idParam = (name) => ({
  [name]: { required: true, validator: isPositiveIntegerString, message: `"${name}" must be a positive integer.` },
});

const adminOnly = [requireAuth, requireRole(UserRole.ADMIN)];

/**
 * Provider registration requests (admin only, every method). Literal paths, registered before the
 * :providerid routes.
 *   GET /providers/registration-requests?status=           - list (optional status filter)
 *   GET /providers/registration-requests/:requestid/documents - submitted documents
 *   PUT /providers/registration-requests/:requestid/status    - { status: APPROVED|REJECTED, adminNote }
 *       APPROVED turns the applicant's account into a PROVIDER; REJECTED needs an adminNote.
 */
const REQUESTS = '/providers/registration-requests';
router.all(REQUESTS, ...adminOnly);
router.get(
  REQUESTS,
  rejectUnknownFields('query', ['status']),
  validate('query', {
    status: {
      required: false,
      validator: (value) => isValidEnumValue(value, ApprovalStatus),
      message: 'status must be PENDING, APPROVED or REJECTED.',
    },
  }),
  providerRegistrationController.listRegistrationRequests,
);
router.all(REQUESTS, methodNotAllowed('GET', 'HEAD'));

const REQUEST_DOCUMENTS = `${REQUESTS}/:requestid/documents`;
router.all(REQUEST_DOCUMENTS, ...adminOnly);
router.get(REQUEST_DOCUMENTS, validate('params', idParam('requestid')), providerRegistrationController.listRequestDocuments);
router.all(REQUEST_DOCUMENTS, methodNotAllowed('GET', 'HEAD'));

const REQUEST_STATUS = `${REQUESTS}/:requestid/status`;
router.all(REQUEST_STATUS, ...adminOnly);
router.put(
  REQUEST_STATUS,
  validate('params', idParam('requestid')),
  rejectUnknownFields('body', ['status', 'adminNote']),
  validate('body', {
    status: {
      required: true,
      validator: (value) => value === ApprovalStatus.APPROVED || value === ApprovalStatus.REJECTED,
      message: 'Status must be APPROVED or REJECTED.',
    },
    adminNote: {
      required: false,
      validator: isTextUpTo(ProviderRegistrationRules.ADMIN_NOTE_MAX_LENGTH),
      message: `adminNote must be a non-empty text of at most ${ProviderRegistrationRules.ADMIN_NOTE_MAX_LENGTH} characters.`,
    },
  }),
  providerRegistrationController.reviewRegistrationRequest,
);
router.all(REQUEST_STATUS, methodNotAllowed('PUT'));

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
