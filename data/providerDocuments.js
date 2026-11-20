/**
 * @typedef {Object} ProviderDocument
 * @property {number} id
 * @property {number} requestId - references registrationRequests.js
 * @property {string} name
 * @property {string} url
 */

/** @type {ProviderDocument[]} */
export const providerDocuments = [
  { id: 1, requestId: 1, name: 'Πιστοποιητικό Δήμου', url: 'https://panhgyrtzhs.gr/docs/req1-cert.pdf' },
  { id: 2, requestId: 2, name: 'Καταστατικό Συλλόγου', url: 'https://panhgyrtzhs.gr/docs/req2-charter.pdf' },
  { id: 3, requestId: 3, name: 'Βεβαίωση Λειτουργίας', url: 'https://panhgyrtzhs.gr/docs/req3-license.pdf' },
  { id: 4, requestId: 4, name: 'Άδεια Λειτουργίας', url: 'https://panhgyrtzhs.gr/docs/req4-license.pdf' },
  { id: 5, requestId: 5, name: 'Καταστατικό Συλλόγου', url: 'https://panhgyrtzhs.gr/docs/req5-charter.pdf' },
  { id: 6, requestId: 5, name: 'Ταυτότητα Εκπροσώπου', url: 'https://panhgyrtzhs.gr/docs/req5-id.pdf' },
  { id: 7, requestId: 6, name: 'Πιστοποιητικό Επιχείρησης', url: 'https://panhgyrtzhs.gr/docs/req6-cert.pdf' },
];
