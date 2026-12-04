import { events } from '../data/events.js';
import { ratings } from '../data/ratings.js';
import { users } from '../data/users.js';
import { reservations } from '../data/reservations.js';
import { interests } from '../data/interests.js';
import { ApprovalStatus, EventCategory, EventRules, UserRole } from '../config/constants.js';
import { AppError } from '../middleware/errorHandler.js';
import { eventStartsAt, todayInGreece } from '../utils/helpers.js';
import { createIdSequence } from '../utils/ids.js';
import { deleteEventImage } from './imageStorageService.js';

/** Event ids are never reused (see utils/ids.js): other records reference events by id. */
const nextEventId = createIdSequence(events, 'eventID');
import {
  isHttpsUrl,
  isLocalEventImagePath,
  isNonNegativeNumber,
  isTextUpTo,
  isTimeOfDay,
  isValidDateString,
  isValidEnumValue,
} from '../utils/validators.js';

/**
 * Event fields any authorized caller (provider or admin) may write: the EventInput schema in docs/swagger.json.
 */
export const EVENT_INPUT_FIELDS = Object.freeze([
  'eventTitle',
  'date',
  'time',
  'imgEvent',
  'location',
  'region',
  'price',
  'capacity',
  'category',
  'description',
]);

/**
 * Event fields only an ADMIN may write. For everyone else they are managed by the system:
 * status by moderation, providerId/provider by ownership, ticketsSold by sales, rating by user ratings.
 */
export const ADMIN_ONLY_EVENT_FIELDS = Object.freeze(['status', 'providerId', 'provider', 'ticketsSold', 'rating']);

/** Event fields nobody may write: the identifier referenced by reservations, payments, ratings and interests. */
export const IMMUTABLE_EVENT_FIELDS = Object.freeze(['eventID']);

/** EventInput fields required when an event is created (docs/swagger.json); description and imgEvent are optional. */
const REQUIRED_EVENT_FIELDS = EVENT_INPUT_FIELDS.filter((field) => field !== 'description' && field !== 'imgEvent');

/** Value rules for every EventInput field: [check, message]. */
const EVENT_INPUT_RULES = Object.freeze({
  eventTitle: [isTextUpTo(EventRules.TITLE_MAX_LENGTH), `eventTitle must be a text of at most ${EventRules.TITLE_MAX_LENGTH} characters.`],
  date: [isValidDateString, 'date must be a real calendar date (YYYY-MM-DD).'],
  time: [isTimeOfDay, 'time must be a 24-hour time HH:MM (e.g. 21:30).'],
  imgEvent: [
    (value) => value === '' || value === null || isHttpsUrl(value) || isLocalEventImagePath(value),
    'imgEvent must be an https:// link, a local /images/events/<filename> path, or empty.',
  ],
  location: [isTextUpTo(EventRules.LOCATION_MAX_LENGTH), `location must be a text of at most ${EventRules.LOCATION_MAX_LENGTH} characters.`],
  region: [isTextUpTo(EventRules.REGION_MAX_LENGTH), `region must be a text of at most ${EventRules.REGION_MAX_LENGTH} characters.`],
  price: [isNonNegativeNumber, 'price must be a number of 0 or more.'],
  capacity: [(value) => Number.isInteger(value) && value >= 1, 'capacity must be a whole number of 1 or more.'],
  category: [(value) => isValidEnumValue(value, EventCategory), `category must be one of ${Object.values(EventCategory).join(', ')}.`],
  description: [
    (value) => typeof value === 'string' && value.length <= EventRules.DESCRIPTION_MAX_LENGTH,
    `description must be a text of at most ${EventRules.DESCRIPTION_MAX_LENGTH} characters.`,
  ],
});

/**
 * Validates the EventInput values being written. Runs after pickWritableEventFields, so only allowed keys remain.
 *   - create (requireAll): every field except description must be present;
 *   - update: only the fields sent are checked, so null or "" can never blank out a field;
 *   - non-admins cannot set a date in the past.
 * @param {Object} fields - picked fields
 * @param {{requireAll: boolean, isAdmin: boolean, existing?: Object}} options
 * @throws {AppError} 400 VALIDATION_ERROR
 */
function assertValidEventInput(fields, { requireAll, isAdmin, existing }) {
  const invalid = (message) => new AppError(message, 400, 'VALIDATION_ERROR');

  if (requireAll) {
    const missing = REQUIRED_EVENT_FIELDS.filter((field) => fields[field] === undefined);
    if (missing.length > 0) throw invalid(`Missing required fields: ${missing.join(', ')}.`);
  }
  for (const [field, [check, message]] of Object.entries(EVENT_INPUT_RULES)) {
    if (field in fields && !check(fields[field])) throw invalid(message);
  }
  if (!isAdmin && ('date' in fields || 'time' in fields)) {
    const date = fields.date ?? existing?.date;
    const time = fields.time ?? existing?.time ?? '00:00';
    if (date && eventStartsAt(date, time).getTime() <= Date.now()) {
      throw invalid('Event date and time cannot be in the past.');
    }
  }
}

/**
 * Validates values of admin-only fields so an admin cannot store an inconsistent event.
 * @param {Object} fields - admin-only fields being written
 * @throws {AppError} 400 VALIDATION_ERROR
 */
function assertValidAdminFields(fields) {
  const invalid = (message) => new AppError(message, 400, 'VALIDATION_ERROR');

  if ('status' in fields && !isValidEnumValue(fields.status, ApprovalStatus)) {
    throw invalid('Status must be one of PENDING, APPROVED, REJECTED.');
  }
  if ('rating' in fields && !(typeof fields.rating === 'number' && fields.rating >= 0 && fields.rating <= 5)) {
    throw invalid('Rating must be a number between 0 and 5.');
  }
  if ('ticketsSold' in fields && !(Number.isInteger(fields.ticketsSold) && fields.ticketsSold >= 0)) {
    throw invalid('ticketsSold must be a non-negative integer.');
  }
  if ('providerId' in fields && !findProvider(fields.providerId)) {
    throw invalid(`providerId ${fields.providerId} is not a provider account.`);
  }
  if ('provider' in fields && !(typeof fields.provider === 'string' && fields.provider.trim().length > 0)) {
    throw invalid('provider must be a non-empty string.');
  }
}

/**
 * Finds a PROVIDER account by id.
 * @param {number} providerId
 * @returns {import('../data/users.js').User|undefined}
 */
function findProvider(providerId) {
  return users.find((u) => u.id === providerId && u.role === UserRole.PROVIDER);
}

/**
 * Builds a clean object containing only the fields the caller is allowed to write (mass-assignment protection).
 * Never copies the request object itself, so unexpected keys such as "__proto__" can't reach the stored event.
 *
 * @param {Object} eventData - client-supplied fields
 * @param {{role: string}} [actor] - the authenticated user (req.user); missing = least privilege
 * @returns {Object} the allowed fields
 * @throws {AppError} 400 IMMUTABLE_FIELD | 400 UNKNOWN_FIELD | 403 FORBIDDEN_FIELD | 400 VALIDATION_ERROR
 */
export function pickWritableEventFields(eventData, actor) {
  if (eventData === null || typeof eventData !== 'object' || Array.isArray(eventData)) {
    throw new AppError('Event data must be an object.', 400, 'VALIDATION_ERROR');
  }

  const isAdmin = actor?.role === UserRole.ADMIN;
  const keys = Object.keys(eventData);

  const immutable = keys.filter((key) => IMMUTABLE_EVENT_FIELDS.includes(key));
  if (immutable.length > 0) {
    throw new AppError(`These fields cannot be changed: ${immutable.join(', ')}.`, 400, 'IMMUTABLE_FIELD');
  }

  const unknown = keys.filter((key) => !EVENT_INPUT_FIELDS.includes(key) && !ADMIN_ONLY_EVENT_FIELDS.includes(key));
  if (unknown.length > 0) {
    throw new AppError(`Unknown event fields: ${unknown.join(', ')}.`, 400, 'UNKNOWN_FIELD');
  }

  const adminOnly = keys.filter((key) => ADMIN_ONLY_EVENT_FIELDS.includes(key));
  if (adminOnly.length > 0 && !isAdmin) {
    throw new AppError(`Only administrators can set: ${adminOnly.join(', ')}.`, 403, 'FORBIDDEN_FIELD');
  }

  const picked = {};
  for (const key of keys) picked[key] = eventData[key];
  if (isAdmin) assertValidAdminFields(picked);
  return picked;
}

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
  const hasDate = Boolean(date);
  const now = Date.now();
  const matched = events.filter((event) => {
    if (event.status !== ApprovalStatus.APPROVED) return false;
    if (hasDate) {
      if (event.date !== date) return false;
    } else if (eventStartsAt(event.date, event.time).getTime() <= now) {
      return false;
    }
    const locationMatch =
      event.location.toLowerCase().includes(location.toLowerCase()) ||
      event.region.toLowerCase().includes(location.toLowerCase());
    if (!locationMatch) return false;
    if (category && event.category !== category) return false;
    if (maxPrice !== undefined && event.price > maxPrice) return false;
    return true;
  });
  if (!hasDate) {
    matched.sort((a, b) =>
      a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.time !== b.time ? (a.time < b.time ? -1 : 1) : a.eventID - b.eventID,
    );
  }
  return matched;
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
 * Finds an event by id as seen by a given viewer (public event details).
 *
 * Visibility:
 *   - APPROVED events: everyone (guests included);
 *   - PENDING / REJECTED events: only the provider who owns the event and admins.
 * Anyone else gets 404 exactly as if the event did not exist, so unpublished events (and their ids)
 * are never revealed.
 *
 * @param {number} eventId
 * @param {{id: number, role: string}} [viewer] - the authenticated user (req.user), undefined for guests
 * @returns {Object} the event
 * @throws {AppError} 404 NOT_FOUND
 */
export function getVisibleEventById(eventId, viewer) {
  const event = events.find((e) => e.eventID === eventId);
  const canSeeUnpublished =
    viewer?.role === UserRole.ADMIN || (viewer?.role === UserRole.PROVIDER && event?.providerId === viewer.id);

  if (!event || (event.status !== ApprovalStatus.APPROVED && !canSeeUnpublished)) {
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
  const now = Date.now();
  const todayStr = todayInGreece();
  const [y, m, d] = todayStr.split('-').map(Number);
  const weekAgoStr = new Date(Date.UTC(y, m - 1, d - 7)).toISOString().slice(0, 10);

  return events
    .filter(
      (event) =>
        event.status === ApprovalStatus.APPROVED &&
        event.rating > 0 &&
        event.date >= weekAgoStr &&
        event.date <= todayStr &&
        eventStartsAt(event.date, event.time).getTime() <= now,
    )
    .sort((a, b) => b.rating - a.rating)
    .slice(0, limit);
}

/**
 * Returns generic recommended events: upcoming APPROVED events with seats available, soonest first.
 * @param {number} [limit=5]
 * @returns {Array<Object>}
 */
export function getRecommendedEvents(limit = 5) {
  const now = Date.now();
  return events
    .filter(
      (event) =>
        event.status === ApprovalStatus.APPROVED &&
        event.ticketsSold < event.capacity &&
        eventStartsAt(event.date, event.time).getTime() > now,
    )
    .sort((a, b) => (a.date === b.date ? a.eventID - b.eventID : a.date < b.date ? -1 : 1))
    .slice(0, limit);
}

/**
 * Returns every event of one provider in every status (PENDING, APPROVED, REJECTED), soonest first.
 * Only for the provider itself or an admin (the route enforces it): unpublished events are private.
 * @param {number} providerId
 * @returns {Array<Object>}
 */
export function getProviderEvents(providerId) {
  return events
    .filter((event) => event.providerId === providerId)
    .sort((a, b) => (a.date === b.date ? a.eventID - b.eventID : a.date < b.date ? -1 : 1));
}

/**
 * Returns all events awaiting admin approval.
 * @returns {Array<Object>}
 */
export function getPendingEvents() {
  return events.filter((event) => event.status === ApprovalStatus.PENDING);
}

/**
 * Returns an event owned by the given provider, or throws 404.
 * @param {number} providerId
 * @param {number} eventId
 * @returns {Object}
 * @throws {AppError} 404 NOT_FOUND
 */
export function getProviderEventById(providerId, eventId) {
  const event = events.find((e) => e.eventID === eventId && e.providerId === providerId);
  if (!event) {
    throw new AppError('Event not found or unauthorized', 404, 'NOT_FOUND');
  }
  return event;
}

/**
 * Prevents moving a published event away from APPROVED once tickets have been sold.
 * @param {Object} event
 * @param {string} nextStatus
 * @param {number} [ticketsSold]
 * @throws {AppError} 409 EVENT_HAS_SALES
 */
function assertCanLeaveApproved(event, nextStatus, ticketsSold = event.ticketsSold) {
  if (event.status === ApprovalStatus.APPROVED && nextStatus !== ApprovalStatus.APPROVED && ticketsSold > 0) {
    throw new AppError(
      'Cannot change the status of a published event that already has ticket sales.',
      409,
      'EVENT_HAS_SALES',
    );
  }
}

/**
 * Approves or rejects an event (admin moderation).
 * @param {number} eventId
 * @param {string} status - must be ApprovalStatus.APPROVED or ApprovalStatus.REJECTED
 * @returns {Object} the updated event
 * @throws {AppError} if the event doesn't exist, the status is invalid, or an approved event with sales is rejected
 */
export function setEventStatus(eventId, status) {
  if (status !== ApprovalStatus.APPROVED && status !== ApprovalStatus.REJECTED) {
    throw new AppError('Status must be APPROVED or REJECTED.', 400, 'VALIDATION_ERROR');
  }
  const event = getEventById(eventId);
  assertCanLeaveApproved(event, status);
  event.status = status;
  return event;
}

/**
 * Creates a new event for a provider.
 *
 * Providers may only send EventInput fields; the system sets eventID, providerId, the provider's
 * display name, ticketsSold = 0, rating = 0 and status = PENDING (awaiting admin approval).
 * Admins may additionally set the admin-only fields (e.g. publish directly as APPROVED).
 *
 * @param {number} providerId - owner of the event (a PROVIDER account)
 * @param {Object} eventData - client-supplied fields
 * @param {{role: string}} actor - the authenticated user creating the event (req.user)
 * @returns {Object} the created event
 * @throws {AppError} 400/403 for fields the actor may not set, 400 if providerId is not a provider
 */
export function createEvent(providerId, eventData, actor) {
  const fields = pickWritableEventFields(eventData, actor);
  assertValidEventInput(fields, { requireAll: true, isAdmin: actor?.role === UserRole.ADMIN });
  const owner = findProvider(fields.providerId ?? providerId);
  if (!owner) {
    throw new AppError(`providerId ${fields.providerId ?? providerId} is not a provider account.`, 400, 'VALIDATION_ERROR');
  }

  const nextStatus = fields.status ?? ApprovalStatus.PENDING;
  const nextSold = fields.ticketsSold ?? 0;
  if (nextStatus !== ApprovalStatus.APPROVED && nextSold > 0) {
    throw new AppError('Non-approved events cannot have sold tickets.', 400, 'VALIDATION_ERROR');
  }

  const newEvent = {
    ...fields,
    imgEvent: fields.imgEvent || '',
    eventID: nextEventId(),
    providerId: owner.id,
    provider: fields.provider ?? owner.organization ?? owner.username,
    ticketsSold: nextSold,
    rating: fields.rating ?? 0,
    status: nextStatus,
  };
  events.push(newEvent);
  return newEvent;
}

/**
 * Updates an existing event.
 *
 * Editing rules:
 *   - Providers (any non-admin) may edit an event ONLY while it is PENDING, i.e. before an admin has
 *     reviewed it. Once APPROVED or REJECTED it is locked for them (409 EVENT_NOT_EDITABLE) and
 *     nothing changes. An allowed edit keeps the event PENDING, so the admin reviews the new version.
 *   - Providers may only change EventInput fields (see pickWritableEventFields).
 *   - Admins may edit any event in any status, including the admin-only fields; their edits keep the
 *     current status unless they set one explicitly.
 *   - eventID can never be changed.
 *
 * @param {number} eventId
 * @param {Object} eventData - client-supplied fields to overwrite
 * @param {{role: string}} actor - the authenticated user editing the event (req.user)
 * @returns {Object} the updated event
 * @throws {AppError} 400/403 for fields the actor may not set; 404 if the event doesn't exist;
 *   409 EVENT_NOT_EDITABLE if a non-admin edits an event that is no longer PENDING
 */
export function updateEvent(eventId, eventData, actor) {
  const fields = pickWritableEventFields(eventData, actor);
  const event = getEventById(eventId);
  const isAdmin = actor?.role === UserRole.ADMIN;

  if (!isAdmin && event.status !== ApprovalStatus.PENDING) {
    throw new AppError(
      `This event is ${event.status} and can no longer be edited. Only events pending approval can be changed.`,
      409,
      'EVENT_NOT_EDITABLE',
    );
  }
  assertValidEventInput(fields, { requireAll: false, isAdmin, existing: event });
  const soldAfterUpdate = fields.ticketsSold ?? event.ticketsSold;
  if (isAdmin && 'status' in fields) {
    assertCanLeaveApproved(event, fields.status, soldAfterUpdate);
  }
  const statusAfterUpdate = isAdmin ? (fields.status ?? event.status) : ApprovalStatus.PENDING;
  if (statusAfterUpdate !== ApprovalStatus.APPROVED && soldAfterUpdate > 0) {
    throw new AppError('Non-approved events cannot have sold tickets.', 400, 'VALIDATION_ERROR');
  }
  if ('capacity' in fields && fields.capacity < soldAfterUpdate) {
    throw new AppError(`capacity cannot be lower than the ${soldAfterUpdate} tickets already sold.`, 400, 'VALIDATION_ERROR');
  }

  const previousImage = event.imgEvent;
  for (const [key, value] of Object.entries(fields)) event[key] = value;
  if ('imgEvent' in fields) event.imgEvent = fields.imgEvent || '';
  if ('providerId' in fields && !('provider' in fields)) {
    const owner = findProvider(fields.providerId);
    event.provider = owner.organization ?? owner.username;
  }
  if (!isAdmin) event.status = ApprovalStatus.PENDING;
  if ('imgEvent' in fields && previousImage && previousImage !== event.imgEvent) {
    void deleteEventImage(previousImage);
  }
  return event;
}

/**
 * Removes, in place, every item of a collection that belongs to an event.
 * @param {Array<{eventId: number}>} collection
 * @param {number} eventId
 */
function removeEventRows(collection, eventId) {
  for (let i = collection.length - 1; i >= 0; i--) {
    if (collection[i].eventId === eventId) collection.splice(i, 1);
  }
}

/**
 * Deletes an event, together with the records that mean nothing without it:
 *   - its reservations are released (they only held seats of this event);
 *   - its interests are removed (they only fed "my events" and recommendations).
 * Payments and ratings are KEPT as history (money changed hands; ratings are past feedback), and
 * the deletion request keeps a snapshot of the event. Event ids are never reused, so these kept
 * records can never attach to a later event. Every delete path (provider, admin, approved deletion
 * request) goes through this function.
 * @param {number} eventId
 * @throws {AppError} if the event doesn't exist
 */
export function deleteEvent(eventId) {
  const index = events.findIndex((e) => e.eventID === eventId);
  if (index === -1) {
    throw new AppError(`Event ${eventId} not found.`, 404, 'NOT_FOUND');
  }
  const [removed] = events.splice(index, 1);
  removeEventRows(reservations, eventId);
  removeEventRows(interests, eventId);
  if (removed.imgEvent) {
    void deleteEventImage(removed.imgEvent);
  }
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
