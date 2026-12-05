import { randomUUID } from 'node:crypto';
import { ApprovalStatus, MyEventStatus, PaymentMethod, ReservationRules } from '../config/constants.js';
import { events } from '../data/events.js';
import { interests } from '../data/interests.js';
import { payments } from '../data/payments.js';
import { ratings } from '../data/ratings.js';
import { reservations } from '../data/reservations.js';
import { AppError } from '../middleware/errorHandler.js';
import { createIdSequence } from '../utils/ids.js';
import { eventStartsAt } from '../utils/helpers.js';
import { getEventById, getRecommendedEvents, updateEventRating } from './eventsService.js';

const nextReservationId = createIdSequence(reservations);
const nextPaymentId = createIdSequence(payments);

const eventDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Athens' });
const today = () => eventDate.format(new Date());

function invalid(message) {
  return new AppError(message, 400, 'VALIDATION_ERROR');
}

function conflict(message) {
  return new AppError(message, 409, 'CONFLICT');
}

function matches(userId, eventId) {
  return (entry) => entry.userId === userId && entry.eventId === eventId;
}

/**
 * Reservations are temporary seat holds (ReservationRules): an unpaid one lapses at `expiresAt`
 * (48 h after it was made, or the event start if that is sooner). A lapsed reservation holds no
 * seats, is not shown as RESERVED and does not count as activity for rating. Paying turns a
 * reservation into tickets. Lapsed rows are deleted by purgeExpiredReservations (server.js), but
 * correctness never depends on that timer: every check below uses isActiveReservation.
 * @param {{expiresAt?: string}} reservation
 * @param {number} [now=Date.now()]
 * @returns {boolean} false for a lapsed reservation or one without an expiry
 */
export function isActiveReservation(reservation, now = Date.now()) {
  const expiresAt = Date.parse(reservation.expiresAt);
  return Number.isFinite(expiresAt) && expiresAt > now;
}

/**
 * When a reservation made now for this event lapses: 48 h from now, or the event start if sooner.
 * @param {{date: string, time: string}} event
 * @param {number} [now=Date.now()]
 * @returns {string} ISO timestamp
 */
export function reservationExpiry(event, now = Date.now()) {
  const start = eventStartsAt(event.date, event.time).getTime();
  return new Date(Math.min(now + ReservationRules.RESERVATION_TTL_MS, start)).toISOString();
}

/** The user's active (not lapsed) reservation for an event, if any. */
function activeReservationOf(userId, eventId, now = Date.now()) {
  return reservations.find((entry) => matches(userId, eventId)(entry) && isActiveReservation(entry, now));
}

/** Removes, in place, every reservation matching the predicate. @returns {number} how many */
function removeReservations(predicate) {
  let removed = 0;
  for (let i = reservations.length - 1; i >= 0; i--) {
    if (predicate(reservations[i])) {
      reservations.splice(i, 1);
      removed++;
    }
  }
  return removed;
}

function getApprovedEvent(eventId) {
  const event = getEventById(eventId);
  if (event.status !== ApprovalStatus.APPROVED) {
    throw new AppError('Event not found.', 404, 'NOT_FOUND');
  }
  return event;
}

function getAvailableEvent(eventId, numberOfTickets, existingReservation) {
  const event = getApprovedEvent(eventId);
  const now = Date.now();
  if (eventStartsAt(event.date, event.time).getTime() <= now) {
    throw invalid('The event has already started or passed.');
  }
  if (!Number.isSafeInteger(numberOfTickets) || numberOfTickets < 1) {
    throw invalid('numberOfTickets must be a positive integer.');
  }
  if (numberOfTickets > ReservationRules.MAX_TICKETS_PER_USER) {
    throw invalid(`At most ${ReservationRules.MAX_TICKETS_PER_USER} tickets per user for one event.`);
  }

  const heldTickets = reservations
    .filter((entry) => entry.eventId === eventId && entry !== existingReservation && isActiveReservation(entry, now))
    .reduce((total, entry) => total + entry.numberOfTickets, 0);
  if (event.ticketsSold + heldTickets + numberOfTickets > event.capacity) {
    throw conflict('There are not enough tickets available.');
  }
  return event;
}

export function getMyEvents(userId) {
  const statuses = new Map();
  for (const entry of interests) {
    if (entry.userId === userId && entry.interested) {
      statuses.set(entry.eventId, MyEventStatus.INTERESTED);
    }
  }
  const now = Date.now();
  for (const entry of reservations) {
    if (entry.userId === userId && isActiveReservation(entry, now)) statuses.set(entry.eventId, MyEventStatus.RESERVED);
  }
  for (const entry of payments) {
    if (entry.userId === userId) statuses.set(entry.eventId, MyEventStatus.PURCHASED);
  }
  return events
    .filter((event) => event.status === ApprovalStatus.APPROVED && statuses.has(event.eventID))
    .map((event) => ({ ...event, myEventStatus: statuses.get(event.eventID) }));
}

export function declareInterest(userId, eventId, interest) {
  const event = getApprovedEvent(eventId);
  if (typeof interest !== 'boolean') throw invalid('interest must be a boolean.');
  if (interest && eventStartsAt(event.date, event.time).getTime() <= Date.now()) {
    throw invalid('This event has already started or passed.');
  }
  const existing = interests.find(matches(userId, eventId));
  if (existing) {
    existing.interested = interest;
    return existing;
  }

  const entry = { userId, eventId, interested: interest };
  if (interest) interests.push(entry);
  return entry;
}

export function addMyEvent(userId, eventId, status) {
  getApprovedEvent(eventId);
  const belongsToUser = matches(userId, eventId);
  switch (status) {
    case MyEventStatus.INTERESTED:
      declareInterest(userId, eventId, true);
      break;
    case MyEventStatus.RESERVED:
      if (!activeReservationOf(userId, eventId)) throw invalid('Reserve the event first.');
      break;
    case MyEventStatus.PURCHASED:
      if (!payments.some(belongsToUser)) throw invalid('Complete payment first.');
      break;
    default:
      throw invalid('status must be PURCHASED, RESERVED, or INTERESTED.');
  }
  return { eventId, status };
}

/**
 * Reserves (holds) seats until the reservation is paid or lapses (see isActiveReservation).
 * At most one active reservation or payment per user per event, of at most MAX_TICKETS_PER_USER tickets.
 */
export function reserveEvent(userId, eventId, numberOfTickets) {
  const event = getAvailableEvent(eventId, numberOfTickets);
  const belongsToUser = matches(userId, eventId);
  if (activeReservationOf(userId, eventId) || payments.some(belongsToUser)) {
    throw conflict('The user already has a reservation or payment for this event.');
  }

  // A lapsed reservation of this user for this event is replaced by the new one.
  removeReservations(belongsToUser);
  const now = Date.now();
  const reservation = {
    id: nextReservationId(),
    userId,
    eventId,
    numberOfTickets,
    reservedAt: new Date(now).toISOString(),
    expiresAt: reservationExpiry(event, now),
  };
  reservations.push(reservation);
  if (event.price === 0) {
    const existingInterest = interests.find(belongsToUser);
    if (existingInterest) existingInterest.interested = true;
    else interests.push({ userId, eventId, interested: true });
  }
  return reservation;
}

export function prepayForEvent(userId, eventId, numberOfTickets, paymentMethod) {
  if (!Object.values(PaymentMethod).includes(paymentMethod)) {
    throw invalid('paymentMethod must be CARD, PAYPAL, or BANK_TRANSFER.');
  }
  const belongsToUser = matches(userId, eventId);
  // Only an active reservation's seats count as the user's own; a lapsed one holds nothing.
  const reservation = activeReservationOf(userId, eventId);
  const event = getAvailableEvent(eventId, numberOfTickets, reservation);
  if (payments.some(belongsToUser)) throw conflict('The user has already paid for this event.');

  const payment = {
    id: nextPaymentId(),
    userId,
    eventId,
    numberOfTickets,
    paymentMethod,
    amount: Math.round(event.price * 100) * numberOfTickets / 100,
    qrCode: randomUUID(),
    paidAt: today(),
  };
  payments.push(payment);
  event.ticketsSold += numberOfTickets;
  removeReservations(belongsToUser); // the hold (active or lapsed) became tickets
  return payment;
}

export function ratePastEvent(userId, eventId, rating) {
  const event = getApprovedEvent(eventId);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw invalid('rating must be an integer between 1 and 5.');
  }
  if (eventStartsAt(event.date, event.time).getTime() > Date.now()) {
    throw invalid('Only past events can be rated.');
  }

  // An unpaid reservation lapses by the time the event starts, so it never counts here: attending
  // means having paid (or, for free events where price === 0, having declared interest).
  const belongsToUser = matches(userId, eventId);
  const hasPaid = payments.some(belongsToUser);
  const declaredInterest = event.price === 0 && interests.some((entry) => belongsToUser(entry) && entry.interested);
  if (!hasPaid && !declaredInterest) {
    throw invalid(
      event.price > 0
        ? 'The user must have paid for this event to rate it.'
        : 'The user must have declared interest in or paid for this free event.',
    );
  }

  const entry = { userId, eventId, rating, ratedAt: today() };
  const index = ratings.findIndex(belongsToUser);
  if (index === -1) ratings.push(entry);
  else ratings[index] = entry;
  updateEventRating(eventId);
  return { ...entry, averageRating: event.rating };
}

export function getUserRecommendedEvents(userId) {
  const myEvents = getMyEvents(userId);
  const savedIds = new Set(myEvents.map((event) => event.eventID));
  const preferredCategories = new Set(myEvents.map((event) => event.category));

  return getRecommendedEvents(events.length)
    .filter((event) => !savedIds.has(event.eventID))
    .sort((a, b) => Number(preferredCategories.has(b.category)) - Number(preferredCategories.has(a.category)))
    .slice(0, 5);
}

/**
 * Deletes every lapsed reservation (they hold no seats; see isActiveReservation). Run periodically
 * by server.js so they do not pile up in memory.
 * @param {{now?: number}} [options]
 * @returns {number} how many were deleted
 */
export function purgeExpiredReservations({ now = Date.now() } = {}) {
  return removeReservations((entry) => !isActiveReservation(entry, now));
}

/**
 * Releases what a deleted account still held: its reservations (seats go back on sale) and its
 * interests. Payments and ratings are kept as records of past activity (user ids are never reused).
 * Called by the user-delete hook in config/auth.js, so it covers self-service deletion and the
 * purge of unverified accounts alike.
 * @param {number} userId
 * @returns {{reservations: number, interests: number}} how many rows were removed
 */
export function releaseUserActivity(userId) {
  const releasedReservations = removeReservations((entry) => entry.userId === userId);
  let removedInterests = 0;
  for (let i = interests.length - 1; i >= 0; i--) {
    if (interests[i].userId === userId) {
      interests.splice(i, 1);
      removedInterests++;
    }
  }
  return { reservations: releasedReservations, interests: removedInterests };
}
