import { UserRole } from '../config/constants.js';

/**
 * @typedef {Object} User
 * @property {number} id
 * @property {string} username
 * @property {string} email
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
  // 5 extra USER humans
  { id: 11, username: 'dimitris_v', email: 'dimitris.v@gmail.com', password: 'User123!', role: UserRole.USER, isBanned: false },
  { id: 12, username: 'anna_k', email: 'anna.k@gmail.com', password: 'User123!', role: UserRole.USER, isBanned: false },
  { id: 13, username: 'petros_s', email: 'petros.s@gmail.com', password: 'User123!', role: UserRole.USER, isBanned: false },
  { id: 14, username: 'katerina_m', email: 'katerina.m@gmail.com', password: 'User123!', role: UserRole.USER, isBanned: false },
  { id: 15, username: 'giorgos_t', email: 'giorgos.t@gmail.com', password: 'User123!', role: UserRole.USER, isBanned: false },
  // 5 extra ADMIN humans
  { id: 16, username: 'admin_nikos', email: 'nikos.admin@panhgyrtzhs.gr', password: 'Admin123!', role: UserRole.ADMIN, isBanned: false },
  { id: 17, username: 'admin_eleni', email: 'eleni.admin@panhgyrtzhs.gr', password: 'Admin123!', role: UserRole.ADMIN, isBanned: false },
  { id: 18, username: 'admin_kostas', email: 'kostas.admin@panhgyrtzhs.gr', password: 'Admin123!', role: UserRole.ADMIN, isBanned: false },
  { id: 19, username: 'admin_sofia', email: 'sofia.admin@panhgyrtzhs.gr', password: 'Admin123!', role: UserRole.ADMIN, isBanned: false },
  { id: 20, username: 'admin_thanasis', email: 'thanasis.admin@panhgyrtzhs.gr', password: 'Admin123!', role: UserRole.ADMIN, isBanned: false },
  // 5 extra PROVIDER humans
  {
    id: 21,
    username: 'dimos_irakleiou',
    email: 'events@heraklion.gov.gr',
    password: 'Provider123!',
    role: UserRole.PROVIDER,
    isBanned: false,
    organization: 'Δήμος Ηρακλείου',
    phone: '2810223344',
    area: 'Ηράκλειο',
  },
  {
    id: 22,
    username: 'syllogos_ioanninon',
    email: 'info@syllogos-ioanninon.gr',
    password: 'Provider123!',
    role: UserRole.PROVIDER,
    isBanned: false,
    organization: 'Πολιτιστικός Σύλλογος Ιωαννίνων',
    phone: '2651033445',
    area: 'Ιωάννινα',
  },
  {
    id: 23,
    username: 'kalamata_festival',
    email: 'contact@kalamatafestival.gr',
    password: 'Provider123!',
    role: UserRole.PROVIDER,
    isBanned: false,
    organization: 'Φεστιβάλ Καλαμάτας',
    phone: '2721044556',
    area: 'Καλαμάτα',
  },
  {
    id: 24,
    username: 'aegean_nights',
    email: 'info@aegeannights.gr',
    password: 'Provider123!',
    role: UserRole.PROVIDER,
    isBanned: false,
    organization: 'Νύχτες Αιγαίου',
    phone: '2284055667',
    area: 'Πάρος',
  },
  {
    id: 25,
    username: 'volos_culture',
    email: 'events@volosculture.gr',
    password: 'Provider123!',
    role: UserRole.PROVIDER,
    isBanned: false,
    organization: 'Πολιτιστικός Οργανισμός Βόλου',
    phone: '2421066778',
    area: 'Βόλος',
  },
  // 2 extra banned USER humans
  { id: 26, username: 'vasilis_r', email: 'vasilis.r@gmail.com', password: 'User123!', role: UserRole.USER, isBanned: true },
  { id: 27, username: 'christina_l', email: 'christina.l@gmail.com', password: 'User123!', role: UserRole.USER, isBanned: true },
  // 2 extra banned PROVIDER humans
  {
    id: 28,
    username: 'crete_summer_fest',
    email: 'info@cretesummerfest.gr',
    password: 'Provider123!',
    role: UserRole.PROVIDER,
    isBanned: true,
    organization: 'Κρήτη Summer Fest',
    phone: '2821077889',
    area: 'Χανιά',
  },
  {
    id: 29,
    username: 'rhodes_live_events',
    email: 'contact@rhodeslive.gr',
    password: 'Provider123!',
    role: UserRole.PROVIDER,
    isBanned: true,
    organization: 'Ρόδος Live Events',
    phone: '2241088990',
    area: 'Ρόδος',
  },
];
