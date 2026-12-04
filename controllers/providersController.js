import * as usersService from '../services/usersService.js';
import * as eventsService from '../services/eventsService.js';
import * as eventDeletionService from '../services/eventDeletionService.js';
import * as subscriptionService from '../services/subscriptionService.js';
import * as imageStorageService from '../services/imageStorageService.js';
import { successResponse } from '../utils/responses.js';
import { AppError } from '../middleware/errorHandler.js';
import { asyncHandler } from '../utils/helpers.js';

/**
 * Controller handling provider operations: landing page, events and subscriptions.
 * Provider sign-up and registration review live in providerRegistrationController.js.
 */

/**
 * GET /providers/{providerid} — provider landing page after login.
 * PLACEHOLDER: returns the provider's profile until the provider dashboard is built.
 */
export const getProviderHome = asyncHandler(async (req, res) => {
  const providerId = parseInt(req.params.providerid, 10);
  
  
  const profile = usersService.getUserProfileById(providerId);

  if (!profile) {
    throw new AppError('Provider not found', 404, 'NOT_FOUND');
  }

  res.set('Cache-Control', 'no-store');
  return res.status(200).json(successResponse({ placeholder: true, profile }, 'Provider home page (placeholder).'));
});


/**
 * 2. POST /providers/{providerid}/event-images - Upload and optimize an event banner image
 */
export const uploadEventImage = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new AppError('An image file is required in the "image" field.', 400, 'VALIDATION_ERROR');
  }

  const uploaded = await imageStorageService.uploadEventImage(req.file.buffer);
  return res.status(201).json(successResponse(uploaded, 'Event image uploaded successfully.'));
});

/**
 * 2. POST /providers/{providerid}/events - Create an event by a provider (createProviderEvent)
 */
export const createProviderEvent = asyncHandler(async (req, res) => {
  const providerId = parseInt(req.params.providerid, 10);

  // eventsService validates the EventInput fields and stores the event as PENDING for admin approval.
  const newEvent = eventsService.createEvent(providerId, req.body, req.user);

  return res.status(201).json(successResponse(newEvent, 'Event created successfully and is pending approval.'));
});

/**
 * GET /providers/{providerid}/events - The provider's own events in every status (listProviderEvents)
 */
export const listProviderEvents = asyncHandler(async (req, res) => {
  const providerId = parseInt(req.params.providerid, 10);
  res.status(200).json(successResponse(eventsService.getProviderEvents(providerId)));
});

/**
 * 3. PUT /providers/{providerid}/events/{eventid} - Update an existing event (updateEvent)
 */
export const updateEvent = asyncHandler(async (req, res) => {
  const providerId = parseInt(req.params.providerid, 10);
  const eventId = parseInt(req.params.eventid, 10);

  eventsService.getProviderEventById(providerId, eventId);

  // Delegates to eventsService so mass-assignment protection and the "providers may only
  // edit a PENDING event" rule are enforced the same way as everywhere else in the app.
  const event = eventsService.updateEvent(eventId, req.body, req.user);

  return res.json(successResponse(event, 'Event updated successfully.'));
});

/**
 * 4. DELETE /providers/{providerid}/events/{eventid} - Delete an event (deleteEvent)
 */
export const deleteEvent = asyncHandler(async (req, res) => {
  const providerId = parseInt(req.params.providerid, 10);
  const eventId = parseInt(req.params.eventid, 10);

  // Delegates to eventDeletionService: a PENDING/REJECTED event is deleted directly, but an
  // APPROVED (published) one is refused (409) — it must go through a deletion request instead.
  eventDeletionService.deleteProviderEvent(providerId, eventId, req.user);

  return res.json(successResponse(null, 'Event deleted successfully.'));
});

/**
 * 5. GET /providers/{providerid}/subscription - Return the current subscription (or null)
 */
export const getSubscription = asyncHandler(async (req, res) => {
  const providerId = parseInt(req.params.providerid, 10);
  const subscription = subscriptionService.getSubscription(providerId);

  return res.status(200).json(successResponse(subscription));
});

/**
 * 6. POST /providers/{providerid}/subscription - Pay for a new monthly subscription
 */
export const createSubscription = asyncHandler(async (req, res) => {
  const providerId = parseInt(req.params.providerid, 10);
  const subscription = subscriptionService.createSubscription(providerId, req.body.paymentMethod);

  return res.status(201).json(successResponse(subscription, 'Subscription paid and active.'));
});

/**
 * 6. PUT /providers/{providerid}/subscription - Cancel or reactivate the current subscription
 */
export const updateSubscription = asyncHandler(async (req, res) => {
  const providerId = parseInt(req.params.providerid, 10);
  const subscription = subscriptionService.updateSubscription(providerId, req.body.isActive);

  return res.json(successResponse(subscription, subscription.isActive ? 'Subscription reactivated.' : 'Subscription cancelled.'));
});