import { ApprovalStatus } from '../config/constants.js';

/**
 * Requests from providers to delete one of their APPROVED (already published) events.
 * Providers cannot delete a published event themselves. An admin reviews the request together with
 * the provider's data and the event's data/activity and approves it (the event is deleted) or rejects it.
 *
 * @typedef {Object} EventDeletionRequest
 * @property {number} id
 * @property {number} eventId - references events.js
 * @property {number} providerId - references users.js (role PROVIDER), owner of the event
 * @property {string} reason - why the provider wants the event deleted
 * @property {string} status - one of ApprovalStatus (PENDING until an admin reviews it)
 * @property {string} requestedAt - ISO timestamp
 * @property {string|null} reviewedAt - ISO timestamp of the admin decision
 * @property {number|null} reviewedBy - admin user id
 * @property {string|null} adminNote - admin's explanation (required when rejecting)
 * @property {Object|null} eventSnapshot - copy of the event taken when it was deleted (audit trail)
 */

/** @type {EventDeletionRequest[]} */
export const eventDeletionRequests = [
  {
    id: 1,
    eventId: 110,
    providerId: 7,
    reason: 'Η εκδήλωση ακυρώνεται λόγω κακοκαιρίας και ο χώρος δεν είναι διαθέσιμος.',
    status: ApprovalStatus.PENDING,
    requestedAt: '2026-11-14T09:30:00.000Z',
    reviewedAt: null,
    reviewedBy: null,
    adminNote: null,
    eventSnapshot: null,
  },
  {
    id: 2,
    eventId: 104,
    providerId: 6,
    reason: 'Θέλουμε να ανεβάσουμε νέα εκδήλωση με διαφορετική ημερομηνία.',
    status: ApprovalStatus.REJECTED,
    requestedAt: '2026-08-20T12:00:00.000Z',
    reviewedAt: '2026-08-21T08:15:00.000Z',
    reviewedBy: 1,
    adminNote: 'Υπάρχουν ήδη πωλημένα εισιτήρια. Ενημερώστε την ημερομηνία μέσω του διαχειριστή.',
    eventSnapshot: null,
  },
];
