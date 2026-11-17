import { randomUUID } from 'node:crypto';
import { ApprovalStatus, MyEventStatus, PaymentMethod } from '../config/constants.js';
import { events } from '../data/events.js';
import { interests } from '../data/interests.js';
import { payments } from '../data/payments.js';
import { ratings } from '../data/ratings.js';
import { reservations } from '../data/reservations.js';
import { AppError } from '../middleware/errorHandler.js';
import { getNextId } from '../utils/helpers.js';
import { getEventById, getRecommendedEvents, updateEventRating } from './eventsService.js';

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

function getApprovedEvent(eventId) {
  const event = getEventById(eventId);
  if (event.status !== ApprovalStatus.APPROVED) {
    throw new AppError('Event not found.', 404, 'NOT_FOUND');
  }
  return event;
}

function getAvailableEvent(eventId, numberOfTickets, existingReservation) {
  const event = getApprovedEvent(eventId);
  if (event.date < today()) {
    throw invalid('The event has already passed.');
  }
  if (!Number.isSafeInteger(numberOfTickets) || numberOfTickets < 1) {
    throw invalid('numberOfTickets must be a positive integer.');
  }

  const heldTickets = reservations
    .filter((entry) => entry.eventId === eventId && entry !== existingReservation)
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
  for (const entry of reservations) {
    if (entry.userId === userId) statuses.set(entry.eventId, MyEventStatus.RESERVED);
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
  if (interest && event.date < today()) throw invalid('This event has already passed.');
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
      if (!reservations.some(belongsToUser)) throw invalid('Reserve the event first.');
      break;
    case MyEventStatus.PURCHASED:
      if (!payments.some(belongsToUser)) throw invalid('Complete payment first.');
      break;
    default:
      throw invalid('status must be PURCHASED, RESERVED, or INTERESTED.');
  }
  return { eventId, status };
}

export function reserveEvent(userId, eventId, numberOfTickets) {
  getAvailableEvent(eventId, numberOfTickets);
  const belongsToUser = matches(userId, eventId);
  if (reservations.some(belongsToUser) || payments.some(belongsToUser)) {
    throw conflict('The user already has a reservation or payment for this event.');
  }

  const reservation = {
    id: getNextId(reservations), userId, eventId, numberOfTickets, reservedAt: today(),
  };
  reservations.push(reservation);
  return reservation;
}

export function prepayForEvent(userId, eventId, numberOfTickets, paymentMethod) {
  if (!Object.values(PaymentMethod).includes(paymentMethod)) {
    throw invalid('paymentMethod must be CARD, PAYPAL, or BANK_TRANSFER.');
  }
  const belongsToUser = matches(userId, eventId);
  const reservation = reservations.find(belongsToUser);
  const event = getAvailableEvent(eventId, numberOfTickets, reservation);
  if (payments.some(belongsToUser)) throw conflict('The user has already paid for this event.');

  const payment = {
    id: getNextId(payments),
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
  if (reservation) reservations.splice(reservations.indexOf(reservation), 1);
  return payment;
}

export function ratePastEvent(userId, eventId, rating) {
  const event = getApprovedEvent(eventId);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw invalid('rating must be an integer between 1 and 5.');
  }
  if (event.date >= today()) throw invalid('Only past events can be rated.');

  const belongsToUser = matches(userId, eventId);
  const declaredInterest = interests.some((entry) => belongsToUser(entry) && entry.interested);
  if (!declaredInterest && !reservations.some(belongsToUser) && !payments.some(belongsToUser)) {
    throw invalid('The user must have declared interest, reserved, or paid for the event.');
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
    .filter((event) => event.date >= today() && !savedIds.has(event.eventID))
    .sort((a, b) => Number(preferredCategories.has(b.category)) - Number(preferredCategories.has(a.category)))
    .slice(0, 5);
}
