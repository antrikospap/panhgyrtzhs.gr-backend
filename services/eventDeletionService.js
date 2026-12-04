import { eventDeletionRequests } from '../data/eventDeletionRequests.js';
import { events } from '../data/events.js';
import { users } from '../data/users.js';
import { subscriptions } from '../data/subscriptions.js';
import { reservations } from '../data/reservations.js';
import { payments } from '../data/payments.js';
import { interests } from '../data/interests.js';
import { ratings } from '../data/ratings.js';
import { ApprovalStatus, UserRole } from '../config/constants.js';
import { AppError } from '../middleware/errorHandler.js';
import { createIdSequence } from '../utils/ids.js';
import { deleteEvent } from './eventsService.js';
import { isActiveReservation } from './userEventsService.js';

const nextRequestId = createIdSequence(eventDeletionRequests);

/**
 * Event deletion policy.
 *
 *   - APPROVED (published) events cannot be deleted by their provider. The provider submits a
 *     deletion request with a reason; an admin reviews it together with the provider's data and the
 *     event's data/activity, then approves it (the event is deleted) or rejects it (the event stays).
 *   - PENDING and REJECTED events were never public, so their provider can delete them directly.
 *   - Admins can delete any event directly; pending deletion requests for it are closed automatically.
 *   - Providers can only act on their own events. Someone else's event is reported as "not found"
 *     so providers cannot discover other providers' event ids.
 */

const isAdmin = (actor) => actor?.role === UserRole.ADMIN;
const hasEventSales = (event) => event.ticketsSold > 0 || payments.some((p) => p.eventId === event.eventID);

/**
 * Returns the event if it exists and belongs to the provider, otherwise throws 404.
 * @param {number} providerId
 * @param {number} eventId
 * @returns {Object}
 */
function findOwnedEvent(providerId, eventId) {
  const event = events.find((e) => e.eventID === eventId);
  if (!event || event.providerId !== providerId) {
    throw new AppError(`Event ${eventId} not found for provider ${providerId}.`, 404, 'NOT_FOUND');
  }
  return event;
}

/**
 * @param {number} requestId
 * @returns {import('../data/eventDeletionRequests.js').EventDeletionRequest}
 */
function findRequest(requestId) {
  const request = eventDeletionRequests.find((r) => r.id === requestId);
  if (!request) {
    throw new AppError(`Deletion request ${requestId} not found.`, 404, 'NOT_FOUND');
  }
  return request;
}

/**
 * Activity linked to an event that the admin needs to weigh before deleting it.
 * @param {number} eventId
 * @returns {{ticketsSold: number, reservations: number, reservedTickets: number, payments: number,
 *   paidTickets: number, revenue: number, interestedUsers: number, ratings: number}}
 */
function eventActivity(eventId) {
  const eventReservations = reservations.filter((r) => r.eventId === eventId && isActiveReservation(r));
  const eventPayments = payments.filter((p) => p.eventId === eventId);
  const event = events.find((e) => e.eventID === eventId);
  return {
    ticketsSold: event?.ticketsSold ?? 0,
    reservations: eventReservations.length,
    reservedTickets: eventReservations.reduce((sum, r) => sum + r.numberOfTickets, 0),
    payments: eventPayments.length,
    paidTickets: eventPayments.reduce((sum, p) => sum + p.numberOfTickets, 0),
    revenue: eventPayments.reduce((sum, p) => sum + p.amount, 0),
    interestedUsers: interests.filter((i) => i.eventId === eventId && i.interested).length,
    ratings: ratings.filter((r) => r.eventId === eventId).length,
  };
}

/**
 * The provider's data shown to the admin: public profile, ban status and subscription.
 * @param {number} providerId
 * @returns {Object|null}
 */
function providerProfile(providerId) {
  const provider = users.find((u) => u.id === providerId);
  if (!provider) return null;
  const { id, username, email, organization, phone, area, isBanned } = provider;
  const subscription = subscriptions
    .filter((s) => s.providerId === providerId)
    .sort((a, b) => (a.startDate < b.startDate ? 1 : -1))[0];
  return {
    id,
    username,
    email,
    organization,
    phone,
    area,
    isBanned,
    subscription: subscription
      ? { isActive: subscription.isActive, startDate: subscription.startDate, nextBillingDate: subscription.nextBillingDate }
      : null,
  };
}

/**
 * Full admin review view of a request: the request, the provider's data, and the event with its activity.
 * After approval the event no longer exists, so its stored snapshot is shown instead.
 * @param {import('../data/eventDeletionRequests.js').EventDeletionRequest} request
 * @returns {Object}
 */
function toReviewView(request) {
  const liveEvent = events.find((e) => e.eventID === request.eventId);
  return {
    ...request,
    provider: providerProfile(request.providerId),
    event: liveEvent ?? request.eventSnapshot,
    eventDeleted: !liveEvent,
    activity: eventActivity(request.eventId),
  };
}

/**
 * Provider: asks the admins to delete one of the provider's APPROVED events.
 * @param {number} providerId
 * @param {number} eventId
 * @param {string} reason
 * @returns {Object} the created request (PENDING)
 * @throws {AppError} 404 not the provider's event; 409 DELETION_REQUEST_NOT_NEEDED for PENDING/REJECTED
 *   events; 409 DELETION_ALREADY_REQUESTED when a request is already pending
 */
export function requestEventDeletion(providerId, eventId, reason) {
  const event = findOwnedEvent(providerId, eventId);

  if (event.status !== ApprovalStatus.APPROVED && !hasEventSales(event)) {
    throw new AppError(
      `This event is ${event.status} and not published, so it can be deleted directly without a request.`,
      409,
      'DELETION_REQUEST_NOT_NEEDED',
    );
  }
  const pending = eventDeletionRequests.find((r) => r.eventId === eventId && r.status === ApprovalStatus.PENDING);
  if (pending) {
    throw new AppError(`A deletion request (#${pending.id}) for this event is already pending.`, 409, 'DELETION_ALREADY_REQUESTED');
  }

  const request = {
    id: nextRequestId(),
    eventId,
    providerId,
    reason: reason.trim(),
    status: ApprovalStatus.PENDING,
    requestedAt: new Date().toISOString(),
    reviewedAt: null,
    reviewedBy: null,
    adminNote: null,
    eventSnapshot: null,
  };
  eventDeletionRequests.push(request);
  return request;
}

/**
 * Provider: lists the provider's own deletion requests and their outcome.
 * @param {number} providerId
 * @returns {Array<Object>}
 */
export function listProviderDeletionRequests(providerId) {
  return eventDeletionRequests
    .filter((r) => r.providerId === providerId)
    .map(({ eventSnapshot, ...request }) => ({
      ...request,
      eventTitle: events.find((e) => e.eventID === request.eventId)?.eventTitle ?? eventSnapshot?.eventTitle ?? null,
    }));
}

/**
 * Admin: lists deletion requests with provider and event data, oldest first.
 * @param {{status?: string}} [filters]
 * @returns {Array<Object>}
 */
export function listDeletionRequests({ status } = {}) {
  return eventDeletionRequests
    .filter((r) => !status || r.status === status)
    .sort((a, b) => (a.requestedAt < b.requestedAt ? -1 : 1))
    .map(toReviewView);
}

/**
 * Admin: one deletion request with provider and event data.
 * @param {number} requestId
 * @returns {Object}
 */
export function getDeletionRequest(requestId) {
  return toReviewView(findRequest(requestId));
}

/**
 * Admin: approves (deletes the event) or rejects (keeps the event) a pending deletion request.
 * @param {number} requestId
 * @param {{status: string, adminNote?: string}} decision
 * @param {{id: number}} admin - the reviewing admin (req.user)
 * @returns {Object} the reviewed request (review view)
 * @throws {AppError} 404; 409 REQUEST_ALREADY_REVIEWED; 400 VALIDATION_ERROR (rejection without a note)
 */
export function reviewDeletionRequest(requestId, { status, adminNote }, admin) {
  const request = findRequest(requestId);

  if (request.status !== ApprovalStatus.PENDING) {
    throw new AppError(`This request was already ${request.status}.`, 409, 'REQUEST_ALREADY_REVIEWED');
  }
  if (status !== ApprovalStatus.APPROVED && status !== ApprovalStatus.REJECTED) {
    throw new AppError('Status must be APPROVED or REJECTED.', 400, 'VALIDATION_ERROR');
  }
  const note = adminNote?.trim() || null;
  if (status === ApprovalStatus.REJECTED && !note) {
    throw new AppError('An adminNote explaining the rejection is required.', 400, 'VALIDATION_ERROR');
  }

  if (status === ApprovalStatus.APPROVED) {
    const event = events.find((e) => e.eventID === request.eventId);
    if (event) {
      request.eventSnapshot = structuredClone(event);
      deleteEvent(event.eventID);
    }
  }

  request.status = status;
  request.adminNote = note;
  request.reviewedAt = new Date().toISOString();
  request.reviewedBy = admin.id;
  return toReviewView(request);
}

/**
 * Deletes an event through the provider route, enforcing the deletion policy.
 * Providers: only their PENDING/REJECTED events (APPROVED -> 409 DELETION_REQUEST_REQUIRED).
 * Admins: any event; pending deletion requests for it are closed as APPROVED.
 * @param {number} providerId - provider from the route
 * @param {number} eventId
 * @param {{id: number, role: string}} actor - req.user
 * @throws {AppError} 404 not the provider's event; 409 DELETION_REQUEST_REQUIRED
 */
export function deleteProviderEvent(providerId, eventId, actor) {
  const event = findOwnedEvent(providerId, eventId);

  if (!isAdmin(actor)) {
    if (event.status === ApprovalStatus.APPROVED || hasEventSales(event)) {
      throw new AppError(
        event.status === ApprovalStatus.APPROVED
          ? 'This event is published. Submit a deletion request for an administrator to review instead.'
          : 'This event has ticket sales or payments. Submit a deletion request for an administrator to review instead.',
        409,
        'DELETION_REQUEST_REQUIRED',
      );
    }
    deleteEvent(eventId);
    return;
  }

  const snapshot = structuredClone(event);
  deleteEvent(eventId);
  for (const request of eventDeletionRequests) {
    if (request.eventId === eventId && request.status === ApprovalStatus.PENDING) {
      Object.assign(request, {
        status: ApprovalStatus.APPROVED,
        adminNote: 'Event deleted directly by an administrator.',
        reviewedAt: new Date().toISOString(),
        reviewedBy: actor.id,
        eventSnapshot: snapshot,
      });
    }
  }
}
