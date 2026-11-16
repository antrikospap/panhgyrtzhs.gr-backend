import { events } from '../data/events.js';
import { ratings } from '../data/ratings.js';
import { ApprovalStatus } from '../config/constants.js';
import { AppError } from '../middleware/errorHandler.js';
import { getNextId } from '../utils/helpers.js';

/**
 * Returns APPROVED events matching the given guest search filters.
 * @param {Object} filters
 * @param {string} filters.location - matched against the event's location or region (case-insensitive substring)
 * @param {string} filters.date - exact match (YYYY-MM-DD)
 * @param {string} [filters.category]
 * @param {number} [filters.maxPrice]
 * @returns {Array<Object>}
 */
export function getEvents({ location, date, category, maxPrice }) {
  return events.filter((event) => {
    if (event.status !== ApprovalStatus.APPROVED) return false;
    if (event.date !== date) return false;
    const locationMatch =
      event.location.toLowerCase().includes(location.toLowerCase()) ||
      event.region.toLowerCase().includes(location.toLowerCase());
    if (!locationMatch) return false;
    if (category && event.category !== category) return false;
    if (maxPrice !== undefined && event.price > maxPrice) return false;
    return true;
  });
}

/**
 * Finds an event by its id.
 * @param {number} eventId
 * @returns {Object} the event
 * @throws {AppError} if no event with this id exists
 */
export function getEventById(eventId) {
  const event = events.find((e) => e.eventID === eventId);
  if (!event) {
    throw new AppError(`Event ${eventId} not found.`, 404, 'NOT_FOUND');
  }
  return event;
}

/**
 * Returns APPROVED events from the previous week, sorted by rating (highest first).
 * @param {number} [limit=5]
 * @returns {Array<Object>}
 */
export function getBestEvents(limit = 5) {
  const today = new Date();
  const weekAgo = new Date(today);
  weekAgo.setDate(weekAgo.getDate() - 7);
  const weekAgoStr = weekAgo.toISOString().slice(0, 10);
  const todayStr = today.toISOString().slice(0, 10);

  return events
    .filter((event) => event.status === ApprovalStatus.APPROVED && event.date >= weekAgoStr && event.date <= todayStr)
    .sort((a, b) => b.rating - a.rating)
    .slice(0, limit);
}

/**
 * Returns generic recommended events: upcoming APPROVED events, soonest first.
 * @param {number} [limit=5]
 * @returns {Array<Object>}
 */
export function getRecommendedEvents(limit = 5) {
  const today = new Date().toISOString().slice(0, 10);
  return events
    .filter((event) => event.status === ApprovalStatus.APPROVED && event.date >= today)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .slice(0, limit);
}

/**
 * Returns all events awaiting admin approval.
 * @returns {Array<Object>}
 */
export function getPendingEvents() {
  return events.filter((event) => event.status === ApprovalStatus.PENDING);
}

/**
 * Approves or rejects an event (admin moderation).
 * @param {number} eventId
 * @param {string} status - must be ApprovalStatus.APPROVED or ApprovalStatus.REJECTED
 * @returns {Object} the updated event
 * @throws {AppError} if the event doesn't exist or the status is invalid
 */
export function setEventStatus(eventId, status) {
  if (status !== ApprovalStatus.APPROVED && status !== ApprovalStatus.REJECTED) {
    throw new AppError('Status must be APPROVED or REJECTED.', 400, 'VALIDATION_ERROR');
  }
  const event = getEventById(eventId);
  event.status = status;
  return event;
}

/**
 * Creates a new event for a provider. New events start as PENDING.
 * @param {number} providerId
 * @param {Object} eventData - EventInput-shaped fields
 * @returns {Object} the created event
 */
export function createEvent(providerId, eventData) {
  const newEvent = {
    eventID: getNextId(events, 'eventID'),
    providerId,
    ticketsSold: 0,
    rating: 0,
    status: ApprovalStatus.PENDING,
    ...eventData,
  };
  events.push(newEvent);
  return newEvent;
}

/**
 * Updates an existing event's writable fields. The event re-enters admin approval (status reset to PENDING).
 * @param {number} eventId
 * @param {Object} eventData - EventInput-shaped fields to overwrite
 * @returns {Object} the updated event
 * @throws {AppError} if the event doesn't exist
 */
export function updateEvent(eventId, eventData) {
  const event = getEventById(eventId);
  Object.assign(event, eventData, { status: ApprovalStatus.PENDING });
  return event;
}

/**
 * Deletes an event.
 * @param {number} eventId
 * @throws {AppError} if the event doesn't exist
 */
export function deleteEvent(eventId) {
  const index = events.findIndex((e) => e.eventID === eventId);
  if (index === -1) {
    throw new AppError(`Event ${eventId} not found.`, 404, 'NOT_FOUND');
  }
  events.splice(index, 1);
}

/**
 * Recomputes and stores an event's average rating from all of its individual ratings.
 * @param {number} eventId
 * @returns {Object} the updated event
 * @throws {AppError} if the event doesn't exist
 */
export function updateEventRating(eventId) {
  const event = getEventById(eventId);
  const eventRatings = ratings.filter((r) => r.eventId === eventId);
  event.rating =
    eventRatings.length === 0
      ? 0
      : Math.round((eventRatings.reduce((sum, r) => sum + r.rating, 0) / eventRatings.length) * 10) / 10;
  return event;
}
