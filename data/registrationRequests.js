import { ApprovalStatus } from '../config/constants.js';

/**
 * @typedef {Object} RegistrationRequest
 * @property {number} id
 * @property {string} providerName
 * @property {string} email
 * @property {string} status - one of ApprovalStatus
 */

/** @type {RegistrationRequest[]} */
export const registrationRequests = [
  { id: 1, providerName: 'Δήμος Θεσσαλονίκης', email: 'events@thessaloniki.gov.gr', status: ApprovalStatus.APPROVED },
  { id: 2, providerName: 'Πολιτιστικός Σύλλογος Λάρισας', email: 'info@syllogos-larisas.gr', status: ApprovalStatus.APPROVED },
  { id: 3, providerName: 'Εκπολιτιστικός Σύλλογος Πατρών', email: 'contact@panigyripatras.gr', status: ApprovalStatus.APPROVED },
  { id: 4, providerName: 'Παραλία Events', email: 'info@paraliaevents.gr', status: ApprovalStatus.APPROVED },
  { id: 5, providerName: 'Πολιτιστικός Σύλλογος Χανίων', email: 'info@syllogoshanion.gr', status: ApprovalStatus.PENDING },
  { id: 6, providerName: 'Rock Fest Productions', email: 'contact@rockfest.gr', status: ApprovalStatus.REJECTED },
];
