import { UserRole } from '../config/constants.js';

/**
 * @typedef {Object} User
 * @property {number} id
 * @property {string} username
 * @property {string} email
 * @property {string} password - mock-only plaintext password, never returned by the real API
 * @property {string} role - one of UserRole
 * @property {boolean} isBanned
 * @property {string} [organization] - providers only
 * @property {string} [phone] - providers only
 * @property {string} [area] - providers only
 */

/** @type {User[]} */
export const users = [
  { id: 1, username: 'admin_maria', email: 'maria.admin@panhgyrtzhs.gr', password: 'Admin123!', role: UserRole.ADMIN, isBanned: false },
  { id: 2, username: 'giannis_k', email: 'giannis.k@gmail.com', password: 'User123!', role: UserRole.USER, isBanned: false },
  { id: 3, username: 'eleni_p', email: 'eleni.p@gmail.com', password: 'User123!', role: UserRole.USER, isBanned: false },
  { id: 4, username: 'kostas_d', email: 'kostas.d@gmail.com', password: 'User123!', role: UserRole.USER, isBanned: false },
  {
    id: 5,
    username: 'dimos_thessalonikis',
    email: 'events@thessaloniki.gov.gr',
    password: 'Provider123!',
    role: UserRole.PROVIDER,
    isBanned: false,
    organization: 'Δήμος Θεσσαλονίκης',
    phone: '2310123456',
    area: 'Θεσσαλονίκη',
  },
  {
    id: 6,
    username: 'politistikos_syllogos_larisas',
    email: 'info@syllogos-larisas.gr',
    password: 'Provider123!',
    role: UserRole.PROVIDER,
    isBanned: false,
    organization: 'Πολιτιστικός Σύλλογος Λάρισας',
    phone: '2410654321',
    area: 'Λάρισα',
  },
  {
    id: 7,
    username: 'panigyri_patras',
    email: 'contact@panigyripatras.gr',
    password: 'Provider123!',
    role: UserRole.PROVIDER,
    isBanned: false,
    organization: 'Εκπολιτιστικός Σύλλογος Πατρών',
    phone: '2610112233',
    area: 'Πάτρα',
  },
  { id: 8, username: 'nikos_b', email: 'nikos.b@gmail.com', password: 'User123!', role: UserRole.USER, isBanned: true },
  {
    id: 9,
    username: 'paralia_events',
    email: 'info@paraliaevents.gr',
    password: 'Provider123!',
    role: UserRole.PROVIDER,
    isBanned: true,
    organization: 'Παραλία Events',
    phone: '2281099887',
    area: 'Σύρος',
  },
  { id: 10, username: 'sofia_m', email: 'sofia.m@gmail.com', password: 'User123!', role: UserRole.USER, isBanned: false },
];
