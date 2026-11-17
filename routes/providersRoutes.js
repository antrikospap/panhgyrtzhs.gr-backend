import { Router } from 'express';
import * as providersController from '../controllers/providersController.js';
import { auth } from '../middleware/auth.js';
import { validate } from '../middleware/validation.js';
import { isNonEmptyString, isValidEmail } from '../utils/validators.js';

/**
 * Providers router — manages provider signup, events, subscriptions, 
 * and admin registration request moderation based on UML class specifications (Role D).
 */
const router = Router();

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
 * @route   POST /providers/{providerid}/events
 * @desc    Create a new provider event
 * @access  Private (Provider)
 */
router.post('/providers/:providerid/events', auth, providersController.createProviderEvent);

/**
 * @route   PUT /providers/{providerid}/events/{eventid}
 * @desc    Update an existing provider event
 * @access  Private (Provider)
 */
router.put('/providers/:providerid/events/:eventid', auth, providersController.updateEvent);

/**
 * @route   DELETE /providers/{providerid}/events/{eventid}
 * @desc    Delete a provider event
 * @access  Private (Provider)
 */
router.delete('/providers/:providerid/events/:eventid', auth, providersController.deleteEvent);

/**
 * @route   POST /providers/{providerid}/subscription
 * @desc    Create / save a provider subscription plan
 * @access  Private (Provider)
 */
router.post('/providers/:providerid/subscription', auth, providersController.createSubscription);

/**
 * @route   PUT /providers/{providerid}/subscription
 * @desc    Update a provider subscription plan or status
 * @access  Private (Provider)
 */
router.put('/providers/:providerid/subscription', auth, providersController.updateSubscription);

/**
 * @route   GET /providers/registration-requests
 * @desc    Retrieve all registration requests (Admin moderation)
 * @access  Private (Admin)
 */
router.get('/providers/registration-requests', auth, providersController.getRegistrationRequests);

/**
 * @route   GET /providers/registration-requests/{requestid}/documents
 * @desc    Retrieve verification documents for a registration request
 * @access  Private (Admin)
 */
router.get('/providers/registration-requests/{requestid}/documents', auth, providersController.getRequestDocuments);

/**
 * @route   PUT /providers/registration-requests/{requestid}/status
 * @desc    Approve or reject a provider registration request
 * @access  Private (Admin)
 */
router.put('/providers/registration-requests/{requestid}/status', auth, providersController.setRegistrationRequestStatus);

export default router;