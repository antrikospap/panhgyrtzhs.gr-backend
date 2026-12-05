import { Router } from 'express';
import * as providersController from '../controllers/providersController.js';
import * as eventDeletionController from '../controllers/eventDeletionController.js';
import * as providerRegistrationController from '../controllers/providerRegistrationController.js';
import { requireAuth, requireRole, requireSelfOrAdmin, methodNotAllowed } from '../middleware/auth.js';
import { imageUploadLimiter } from '../middleware/security.js';
import { uploadSingleEventImage } from '../middleware/upload.js';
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

/*
 * Provider events, deletion requests and subscription. Every path is closed to the public for every
 * HTTP method (the gate runs first via router.all): only the provider itself or an admin gets
 * through, then the ids are validated (400) and unsupported methods get 405.
 * Event bodies (POST/PUT) are checked by pickWritableEventFields in services/eventsService.js, which
 * answers the specific UNKNOWN_FIELD / IMMUTABLE_FIELD / FORBIDDEN_FIELD codes documented in swagger.
 */
const providerParams = validate('params', idParam('providerid'));
const providerEventParams = validate('params', { ...idParam('providerid'), ...idParam('eventid') });

/**
 * /providers/{providerid}/event-images
 *   POST - upload an optional event banner image (multipart/form-data field `image`), returning { url, key }
 */
const PROVIDER_EVENT_IMAGES = '/providers/:providerid/event-images';
router.all(PROVIDER_EVENT_IMAGES, ...providerOnly);
router.post(
  PROVIDER_EVENT_IMAGES,
  providerParams,
  imageUploadLimiter,
  uploadSingleEventImage,
  providersController.uploadEventImage,
);
router.all(PROVIDER_EVENT_IMAGES, methodNotAllowed('POST'));

/**
 * /providers/{providerid}/events
 *   GET  - the provider's own events in every status (PENDING, APPROVED, REJECTED)
 *   POST - create an event (PENDING until an admin approves it)
 */
const PROVIDER_EVENTS = '/providers/:providerid/events';
router.all(PROVIDER_EVENTS, ...providerOnly);
router.get(PROVIDER_EVENTS, providerParams, providersController.listProviderEvents);
router.post(PROVIDER_EVENTS, providerParams, providersController.createProviderEvent);
router.all(PROVIDER_EVENTS, methodNotAllowed('GET', 'HEAD', 'POST'));

/**
 * /providers/{providerid}/events/{eventid}
 *   PUT    - edit an event (providers: only while PENDING)
 *   DELETE - delete an event (providers: PENDING/REJECTED only; published ones need a deletion request)
 */
const PROVIDER_EVENT = '/providers/:providerid/events/:eventid';
router.all(PROVIDER_EVENT, ...providerOnly);
router.put(PROVIDER_EVENT, providerEventParams, providersController.updateEvent);
router.delete(PROVIDER_EVENT, providerEventParams, providersController.deleteEvent);
router.all(PROVIDER_EVENT, methodNotAllowed('PUT', 'DELETE'));

/** /providers/{providerid}/events/{eventid}/deletion-requests — POST { reason }: ask to delete a published event. */
const EVENT_DELETION_REQUESTS = '/providers/:providerid/events/:eventid/deletion-requests';
router.all(EVENT_DELETION_REQUESTS, ...providerOnly);
router.post(
  EVENT_DELETION_REQUESTS,
  providerEventParams,
  rejectUnknownFields('body', ['reason']),
  validate('body', {
    reason: {
      required: true,
      validator: isTextUpTo(DeletionRequestRules.REASON_MAX_LENGTH),
      message: `A reason of at most ${DeletionRequestRules.REASON_MAX_LENGTH} characters is required.`,
    },
  }),
  eventDeletionController.requestEventDeletion,
);
router.all(EVENT_DELETION_REQUESTS, methodNotAllowed('POST'));

/** /providers/{providerid}/deletion-requests — GET the provider's deletion requests and their outcome. */
const PROVIDER_DELETION_REQUESTS = '/providers/:providerid/deletion-requests';
router.all(PROVIDER_DELETION_REQUESTS, ...providerOnly);
router.get(PROVIDER_DELETION_REQUESTS, providerParams, eventDeletionController.listProviderDeletionRequests);
router.all(PROVIDER_DELETION_REQUESTS, methodNotAllowed('GET', 'HEAD'));

/**
 * /providers/{providerid}/subscription
 *   POST - pay for a new monthly subscription ({ paymentMethod })
 *   PUT  - cancel or reactivate the current one ({ isActive })
 */
const SUBSCRIPTION = '/providers/:providerid/subscription';
router.all(SUBSCRIPTION, ...providerOnly);
router.get(SUBSCRIPTION, providerParams, providersController.getSubscription);
router.post(
  SUBSCRIPTION,
  providerParams,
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
router.put(
  SUBSCRIPTION,
  providerParams,
  rejectUnknownFields('body', ['isActive']),
  validate('body', {
    isActive: { required: true, validator: (value) => typeof value === 'boolean', message: 'isActive must be true or false.' },
  }),
  providersController.updateSubscription,
);
router.all(SUBSCRIPTION, methodNotAllowed('GET', 'HEAD', 'POST', 'PUT'));

export default router;
