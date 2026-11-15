/**
 * @typedef {Object} Rating
 * @property {number} userId - references users.js
 * @property {number} eventId - references events.js
 * @property {number} rating - 1 to 5
 * @property {string} ratedAt - YYYY-MM-DD
 */

/** @type {Rating[]} */
export const ratings = [
  { userId: 2, eventId: 101, rating: 5, ratedAt: '2026-07-16' },
  { userId: 3, eventId: 101, rating: 4, ratedAt: '2026-07-17' },
  { userId: 4, eventId: 103, rating: 5, ratedAt: '2026-05-15' },
  { userId: 8, eventId: 104, rating: 3, ratedAt: '2026-09-12' },
  { userId: 3, eventId: 104, rating: 4, ratedAt: '2026-09-13' },
  { userId: 10, eventId: 109, rating: 5, ratedAt: '2026-10-19' },
];
