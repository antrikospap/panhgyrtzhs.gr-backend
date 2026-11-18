import { registrationRequests } from '../data/registrationRequests.js';
import { providerDocuments } from '../data/providerDocuments.js';
import { events } from '../data/events.js';
import { users } from '../data/users.js';
import * as usersService from '../services/usersService.js';
import * as eventsService from '../services/eventsService.js';
import * as eventDeletionService from '../services/eventDeletionService.js';
import { successResponse, errorResponse } from '../utils/responses.js';
import { AppError } from '../middleware/errorHandler.js';
import { asyncHandler, getNextId } from '../utils/helpers.js';
import { ApprovalStatus, UserRole } from '../config/constants.js';

/**
 * Controller handling Provider operations, subscriptions, and registration requests moderation.
 * Aligned with the ProviderPackage and class diagram specifications.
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
 * 1. POST /providersignup - Submit a new potential provider registration request with mandatory documents
 */
export const registerProvider = asyncHandler(async (req, res) => {
  const { providerName, email, organization, phone, area, documents } = req.body;

  // Verification documents are mandatory
  if (!Array.isArray(documents) || documents.length === 0) {
    throw new AppError('All required verification documents must be provided.', 400, 'VALIDATION_ERROR');
  }

  const newRequestId = getNextId(registrationRequests);
  const newRequest = {
    id: newRequestId,
    providerName: providerName || organization,
    email,
    status: ApprovalStatus.PENDING,
  };

  registrationRequests.push(newRequest);

  // Save mandatory verification documents
  documents.forEach((doc) => {
    const newDocId = getNextId(providerDocuments);
    providerDocuments.push({
      id: newDocId,
      requestId: newRequestId,
      name: doc.name || 'Verification Document',
      url: doc.url || '',
    });
  });

  return res.status(201).json(successResponse(newRequest, 'Registration request and documents submitted successfully.'));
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

/**
 * 7. GET /providers/registration-requests - Retrieve all registration requests (getRegistrationRequests)
 */
export const getRegistrationRequests = asyncHandler(async (req, res) => {
  return res.json(successResponse(registrationRequests, 'Registration requests retrieved successfully.'));
});

/**
 * 8. GET /providers/registration-requests/{requestid}/documents - Retrieve documents for a request (getRequestDocuments)
 */
export const getRequestDocuments = asyncHandler(async (req, res) => {
  const requestId = parseInt(req.params.requestid, 10);
  const docs = providerDocuments.filter((d) => d.requestId === requestId);

  return res.json(successResponse(docs, 'Documents retrieved successfully.'));
});

/**
 * 9. PUT /providers/registration-requests/{requestid}/status - Update registration request status (setRegistrationRequestStatus)
 */
export const setRegistrationRequestStatus = asyncHandler(async (req, res) => {
  const requestId = parseInt(req.params.requestid, 10);
  const { status } = req.body;

  const request = registrationRequests.find((r) => r.id === requestId);
  if (!request) {
    throw new AppError('Registration request not found', 404, 'NOT_FOUND');
  }

  request.status = status;

  // If approved, automatically provision the provider user entity
  if (status === ApprovalStatus.APPROVED) {
    const newUserId = getNextId(users);
    users.push({
      id: newUserId,
      username: request.providerName.toLowerCase().replace(/\s+/g, '_'),
      email: request.email,
      password: 'Provider123!',
      role: UserRole.PROVIDER,
      isBanned: false,
      organization: request.providerName,
      phone: '',
      area: '',
    });
  }

  return res.json(successResponse(request, `Request status updated to ${status}.`));
});