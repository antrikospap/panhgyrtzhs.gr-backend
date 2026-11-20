import { Router } from 'express';
import * as providersController from '../controllers/providersController.js';
import * as eventDeletionController from '../controllers/eventDeletionController.js';
import * as providerRegistrationController from '../controllers/providerRegistrationController.js';
import { requireAuth, requireRole, requireSelfOrAdmin, methodNotAllowed } from '../middleware/auth.js';
import { rejectUnknownFields, validate } from '../middleware/validation.js';
import { isPositiveIntegerString, isTextUpTo, isValidEnumValue } from '../utils/validators.js';
import { ApprovalStatus, UserRole, DeletionRequestRules, PaymentMethod, ProviderRegistrationRules } from '../config/constants.js';

/**
 * Providers router — role D: provider events, subscriptions, event deletion requests and the
 * admin review of provider registration requests. POST /providersignup lives in usersRoutes.js;
 * the admin review of deletion requests lives in eventsRoutes.js (/events/deletion-requests).
 */
const router = Router();

const providerOnly = [requireAuth, requireRole(UserRole.PROVIDER, UserRole.ADMIN), requireSelfOrAdmin('providerid')];

const idParam = (name) => ({
  [name]: { required: true, validator: isPositiveIntegerString, message: `"${name}" must be a positive integer.` },
});

const adminOnly = [requireAuth, requireRole(UserRole.ADMIN)];

/**
 * Provider registration requests (admin only). Literal paths, registered before the :providerid routes.
 *   GET /providers/registration-requests?status=              - list (optional status filter)
 *   GET /providers/registration-requests/:requestid/documents - submitted documents
 *   PUT /providers/registration-requests/:requestid/status    - { status: APPROVED|REJECTED, adminNote }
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
 * Provider Home landing page placeholder
 */
const PROVIDER_HOME = '/providers/:providerid(\\d+)';
router.all(PROVIDER_HOME, ...providerOnly);
router.get(PROVIDER_HOME, providersController.getProviderHome);
router.all(PROVIDER_HOME, methodNotAllowed('GET', 'HEAD'));

/**
 * @route   POST /providers/{providerid}/events
 * @access  Private (Provider)
 */
router.post(
  '/providers/:providerid/events', 
  ...providerOnly, 
  validate('params', idParam('providerid')), 
  providersController.createProviderEvent
);

/**
 * @route   PUT /providers/{providerid}/events/{eventid}
 * @access  Private (Provider)
 */
router.put(
  '/providers/:providerid/events/:eventid', 
  ...providerOnly, 
  validate('params', { ...idParam('providerid'), ...idParam('eventid') }), 
  providersController.updateEvent
);

/**
 * @route   DELETE /providers/{providerid}/events/{eventid}
 * @access  Private (Provider)
 */
router.delete(
  '/providers/:providerid/events/:eventid', 
  ...providerOnly, 
  validate('params', { ...idParam('providerid'), ...idParam('eventid') }), 
  providersController.deleteEvent
);

/**
 * @route   POST /providers/{providerid}/events/{eventid}/deletion-requests
 * @access  Private (Provider)
 */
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
  eventDeletionController.requestEventDeletion
);

/**
 * @route   GET /providers/{providerid}/deletion-requests
 * @access  Private (Provider)
 */
router.get(
  '/providers/:providerid/deletion-requests',
  ...providerOnly,
  validate('params', idParam('providerid')),
  eventDeletionController.listProviderDeletionRequests
);

/**
 * @route   POST /providers/{providerid}/subscription
 * @access  Private (Provider)
 */
router.post(
  '/providers/:providerid/subscription',
  ...providerOnly,
  validate('params', idParam('providerid')),
  rejectUnknownFields('body', ['paymentMethod']),
  validate('body', {
    paymentMethod: {
      required: true,
      validator: (value) => isValidEnumValue(value, PaymentMethod),
      message: `paymentMethod must be one of ${Object.values(PaymentMethod).join(', ')}.`,
    },
  }),
  providersController.createSubscription,
);

/**
 * @route   PUT /providers/{providerid}/subscription
 * @access  Private (Provider)
 */
router.put(
  '/providers/:providerid/subscription',
  ...providerOnly,
  validate('params', idParam('providerid')),
  rejectUnknownFields('body', ['isActive']),
  validate('body', {
    isActive: { required: true, validator: (value) => typeof value === 'boolean', message: 'isActive must be true or false.' },
  }),
  providersController.updateSubscription,
);

export default router;