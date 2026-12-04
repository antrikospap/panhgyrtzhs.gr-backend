import { events } from './events.js';
import { ReservationRules } from '../config/constants.js';
import { eventStartsAt } from '../utils/helpers.js';

/**
 * Reservations are temporary seat holds (see ReservationRules and services/userEventsService.js):
 * an unpaid one lapses at `expiresAt` and then holds no seats.
 *
 * @typedef {Object} Reservation
 * @property {number} id
 * @property {number} userId - references users.js
 * @property {number} eventId - references events.js
 * @property {number} numberOfTickets
 * @property {string} reservedAt - ISO timestamp
 * @property {string} expiresAt - ISO timestamp: 48 h after reservedAt, or the event start if sooner
 */

/**
 * Mock data: the seed reservations count as made when the server starts, so those for upcoming
 * events are active for the demo (until 48 h later, or the event start if sooner) and those for past
 * events have already lapsed. Everything lives in memory and is reset on restart.
 */
const SEEDED_AT = Date.now();

/** @returns {Reservation} */
function seed(id, userId, eventId, numberOfTickets) {
  const event = events.find((e) => e.eventID === eventId);
  const start = event ? eventStartsAt(event.date, event.time).getTime() : SEEDED_AT;
  return {
    id,
    userId,
    eventId,
    numberOfTickets,
    reservedAt: new Date(SEEDED_AT).toISOString(),
    expiresAt: new Date(Math.min(SEEDED_AT + ReservationRules.RESERVATION_TTL_MS, start)).toISOString(),
  };
}

/** @type {Reservation[]} */
export const reservations = [
  seed(1, 2, 102, 2),
  seed(2, 3, 105, 4),
  seed(3, 4, 107, 1),
  seed(4, 10, 110, 3),
  seed(5, 4, 101, 3),
  seed(6, 3, 104, 2),
];
