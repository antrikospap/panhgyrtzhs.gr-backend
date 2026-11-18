import { Router } from 'express';
import * as providersController from '../controllers/providersController.js';
import * as eventDeletionController from '../controllers/eventDeletionController.js';
import { requireAuth, requireRole, requireSelfOrAdmin, methodNotAllowed } from '../middleware/auth.js';
import { validate } from '../middleware/validation.js';
import { isNonEmptyString, isValidEmail, isPositiveIntegerString, isTextUpTo } from '../utils/validators.js';
import { UserRole, DeletionRequestRules } from '../config/constants.js';

/**
 * Providers router — manages provider signup, events, subscriptions, 
 * event deletion requests, and admin registration/deletion moderation.
 */
const router = Router();

const providerOnly = [requireAuth, requireRole(UserRole.PROVIDER, UserRole.ADMIN), requireSelfOrAdmin('providerid')];

const idParam = (name) => ({
  [name]: { required: true, validator: isPositiveIntegerString, message: `"${name}" must be a positive integer.` },
});

/**
 * @route   POST /providersignup
 * @desc    Submit a new provider registration request with mandatory documents
 * @access  Public
 */
router.post(
  '/providersignup',
  validate('body', {
    providerName: { required: true, validator: isNonEmptyString, message: 'Provider name is required.' },
    email: { required: true, validator: isValidEmail, message: 'A valid email is required.' },
    documents: {
      required: true,
      validator: (val) => Array.isArray(val) && val.length > 0,
      message: 'Verification documents are required.',
    },
  }),
  providersController.registerProvider
);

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
 * @route   POST /providers/{providerid}/events/{eventid}/deletion-request
 * @access  Private (Provider)
 */
router.post(
  '/providers/:providerid/events/:eventid/deletion-request',
  ...providerOnly,
  validate('params', { ...idParam('providerid'), ...idParam('eventid') }),
  validate('body', {
    reason: {
      required: true,
      validator: isTextUpTo(DeletionRequestRules?.REASON_MAX_LENGTH || 200),
      message: 'A valid reason for deletion is required.',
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
  providersController.createSubscription
);

/**
 * @route   PUT /providers/{providerid}/subscription
 * @access  Private (Provider)
 */
router.put(
  '/providers/:providerid/subscription', 
  ...providerOnly, 
  validate('params', idParam('providerid')), 
  providersController.updateSubscription
);

/**
 * @route   GET /providers/registration-requests
 * @access  Private (Admin)
 */
router.get('/providers/registration-requests', requireAuth, requireRole(UserRole.ADMIN), providersController.getRegistrationRequests);

/**
 * @route   GET /providers/registration-requests/{requestid}/documents
 * @access  Private (Admin)
 */
router.get(
  '/providers/registration-requests/:requestid/documents', 
  requireAuth, 
  requireRole(UserRole.ADMIN), 
  validate('params', idParam('requestid')), 
  providersController.getRequestDocuments
);

/**
 * @route   PUT /providers/registration-requests/{requestid}/status
 * @access  Private (Admin)
 */
router.put(
  '/providers/registration-requests/:requestid/status', 
  requireAuth, 
  requireRole(UserRole.ADMIN), 
  validate('params', idParam('requestid')), 
  providersController.setRegistrationRequestStatus
);

/**
 * @route   GET /admin/event-deletion-requests
 * @access  Private (Admin)
 */
router.get('/admin/event-deletion-requests', requireAuth, requireRole(UserRole.ADMIN), eventDeletionController.getEventDeletionRequests);

/**
 * @route   PUT /admin/event-deletion-requests/{requestid}/status
 * @access  Private (Admin)
 */
router.put(
  '/admin/event-deletion-requests/:requestid/status', 
  requireAuth, 
  requireRole(UserRole.ADMIN), 
  validate('params', idParam('requestid')), 
  eventDeletionController.reviewEventDeletionRequest
);

export default router;