/**
 * @typedef {Object} Interest
 * @property {number} userId - references users.js
 * @property {number} eventId - references events.js
 * @property {boolean} interested - false means the user withdrew their interest
 */

/** @type {Interest[]} */
export const interests = [
  { userId: 2, eventId: 106, interested: true },
  { userId: 3, eventId: 107, interested: true },
  { userId: 4, eventId: 102, interested: true },
  { userId: 10, eventId: 105, interested: false },
  { userId: 8, eventId: 110, interested: true },
  { userId: 3, eventId: 101, interested: true },
];
