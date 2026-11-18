import { events } from '../data/events.js';
import { users } from '../data/users.js';
import * as usersService from '../services/usersService.js';
import * as eventsService from '../services/eventsService.js';
import * as eventDeletionService from '../services/eventDeletionService.js';
import { successResponse } from '../utils/responses.js';
import { AppError } from '../middleware/errorHandler.js';
import { asyncHandler, getNextId } from '../utils/helpers.js';
import { ApprovalStatus } from '../config/constants.js';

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
 * 2. POST /providers/{providerid}/events - Create an event by a provider (createProviderEvent)
 */
export const createProviderEvent = asyncHandler(async (req, res) => {
  const providerId = parseInt(req.params.providerid, 10);
  const {
    eventTitle,
    title, // fallback
    description,
    date,
    time,
    imgEvent,
    location,
    region,
    price,
    capacity,
    category,
  } = req.body;

  // Find the provider to attach their display name
  const providerUser = users.find((u) => u.id === providerId);
  const providerName = providerUser ? providerUser.organization || providerUser.username : 'Unknown Provider';

  const newEventId = getNextId(events, 'eventID');
  const newEvent = {
    eventID: newEventId,
    eventTitle: eventTitle || title,
    providerId,
    provider: providerName,
    description,
    date,
    time: time || '',
    imgEvent: imgEvent || '',
    location,
    region: region || '',
    price: price || 0,
    capacity: capacity || 0,
    ticketsSold: 0,
    rating: 0,
    category,
    status: ApprovalStatus.PENDING,
  };

  events.push(newEvent);

  return res.status(201).json(successResponse(newEvent, 'Event created successfully and is pending approval.'));
});

/**
 * 3. PUT /providers/{providerid}/events/{eventid} - Update an existing event (updateEvent)
 */
export const updateEvent = asyncHandler(async (req, res) => {
  const providerId = parseInt(req.params.providerid, 10);
  const eventId = parseInt(req.params.eventid, 10);

  const existing = events.find((e) => e.eventID === eventId && e.providerId === providerId);
  if (!existing) {
    throw new AppError('Event not found or unauthorized', 404, 'NOT_FOUND');
  }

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
 * 5. POST /providers/{providerid}/subscription - Create / Save subscription (saveSubscription / createSubscription)
 */
export const createSubscription = asyncHandler(async (req, res) => {
  const providerId = parseInt(req.params.providerid, 10);
  const { plan, isActive, token, startDate, endDate } = req.body;

  const subscription = {
    providerId,
    plan: plan || 'PRO',
    isActive: isActive ?? true,
    token: token || null,
    startDate: startDate || new Date().toISOString(),
    endDate: endDate || null,
    status: 'ACTIVE',
    updatedAt: new Date().toISOString(),
  };

  return res.status(201).json(successResponse(subscription, 'Subscription created successfully.'));
});

/**
 * 6. PUT /providers/{providerid}/subscription - Update subscription (updateSubscription)
 */
export const updateSubscription = asyncHandler(async (req, res) => {
  const providerId = parseInt(req.params.providerid, 10);
  const { plan, status, isActive } = req.body;

  const subscription = {
    providerId,
    plan,
    status,
    isActive,
    updatedAt: new Date().toISOString(),
  };

  return res.json(successResponse(subscription, 'Subscription updated successfully.'));
});