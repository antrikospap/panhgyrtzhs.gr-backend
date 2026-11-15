/**
 * @typedef {Object} Reservation
 * @property {number} id
 * @property {number} userId - references users.js
 * @property {number} eventId - references events.js
 * @property {number} numberOfTickets
 * @property {string} reservedAt - YYYY-MM-DD
 */

/** @type {Reservation[]} */
export const reservations = [
  { id: 1, userId: 2, eventId: 102, numberOfTickets: 2, reservedAt: '2026-11-01' },
  { id: 2, userId: 3, eventId: 105, numberOfTickets: 4, reservedAt: '2026-11-05' },
  { id: 3, userId: 4, eventId: 107, numberOfTickets: 1, reservedAt: '2026-11-10' },
  { id: 4, userId: 10, eventId: 110, numberOfTickets: 3, reservedAt: '2026-11-12' },
  { id: 5, userId: 4, eventId: 101, numberOfTickets: 3, reservedAt: '2026-07-01' },
  { id: 6, userId: 3, eventId: 104, numberOfTickets: 2, reservedAt: '2026-09-01' },
];
