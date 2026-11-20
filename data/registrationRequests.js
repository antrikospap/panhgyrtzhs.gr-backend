import { ApprovalStatus } from '../config/constants.js';

/**
 * Provider registration requests (POST /providersignup), reviewed by an admin
 * (services/providerRegistrationService.js).
 *
 * @typedef {Object} RegistrationRequest
 * @property {number} id
 * @property {number|null} userId - the applicant's account (references users.js); null for legacy
 *   mock requests made before accounts were linked (they cannot be approved)
 * @property {string} providerName - the organization
 * @property {string} fullName - the applicant (contact person)
 * @property {string} email
 * @property {string} phone
 * @property {string} area
 * @property {string} status - one of ApprovalStatus (PENDING until an admin reviews it)
 * @property {string} submittedAt - ISO timestamp
 * @property {string|null} reviewedAt - ISO timestamp of the admin decision
 * @property {number|null} reviewedBy - admin user id
 * @property {string|null} adminNote - admin's explanation (required when rejecting)
 */

const reviewed = (reviewedAt, adminNote = null) => ({ reviewedAt, reviewedBy: 1, adminNote });

/** @type {RegistrationRequest[]} */
export const registrationRequests = [
  {
    id: 1, userId: 5, providerName: 'Δήμος Θεσσαλονίκης', fullName: 'Γραφείο Εκδηλώσεων', email: 'events@thessaloniki.gov.gr',
    phone: '2310123456', area: 'Θεσσαλονίκη', status: ApprovalStatus.APPROVED, submittedAt: '2025-01-10T09:00:00.000Z',
    ...reviewed('2025-01-12T10:00:00.000Z'),
  },
  {
    id: 2, userId: 6, providerName: 'Πολιτιστικός Σύλλογος Λάρισας', fullName: 'Μαρία Παπαδοπούλου', email: 'info@syllogos-larisas.gr',
    phone: '2410654321', area: 'Λάρισα', status: ApprovalStatus.APPROVED, submittedAt: '2025-02-03T09:00:00.000Z',
    ...reviewed('2025-02-05T10:00:00.000Z'),
  },
  {
    id: 3, userId: 7, providerName: 'Εκπολιτιστικός Σύλλογος Πατρών', fullName: 'Γιώργος Αντωνίου', email: 'contact@panigyripatras.gr',
    phone: '2610112233', area: 'Πάτρα', status: ApprovalStatus.APPROVED, submittedAt: '2025-03-01T09:00:00.000Z',
    ...reviewed('2025-03-02T10:00:00.000Z'),
  },
  {
    id: 4, userId: 9, providerName: 'Παραλία Events', fullName: 'Νίκος Σταύρου', email: 'info@paraliaevents.gr',
    phone: '2281099887', area: 'Σύρος', status: ApprovalStatus.APPROVED, submittedAt: '2025-04-15T09:00:00.000Z',
    ...reviewed('2025-04-16T10:00:00.000Z'),
  },
  {
    id: 5, userId: null, providerName: 'Πολιτιστικός Σύλλογος Χανίων', fullName: 'Ελένη Μαρκάκη', email: 'info@syllogoshanion.gr',
    phone: '2821055443', area: 'Χανιά', status: ApprovalStatus.PENDING, submittedAt: '2025-05-20T09:00:00.000Z',
    reviewedAt: null, reviewedBy: null, adminNote: null,
  },
  {
    id: 6, userId: null, providerName: 'Rock Fest Productions', fullName: 'Άρης Κωνσταντίνου', email: 'contact@rockfest.gr',
    phone: '2109988776', area: 'Αθήνα', status: ApprovalStatus.REJECTED, submittedAt: '2025-06-01T09:00:00.000Z',
    ...reviewed('2025-06-03T10:00:00.000Z', 'The submitted documents do not prove that the company exists.'),
  },
];
