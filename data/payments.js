import { PaymentMethod } from '../config/constants.js';

/**
 * @typedef {Object} Payment
 * @property {number} id
 * @property {number} userId - references users.js
 * @property {number} eventId - references events.js
 * @property {number} numberOfTickets
 * @property {string} paymentMethod - one of PaymentMethod
 * @property {number} amount
 * @property {string} qrCode - unique proof-of-payment code
 * @property {string} paidAt - YYYY-MM-DD
 */

/** @type {Payment[]} */
export const payments = [
  { id: 1, userId: 2, eventId: 101, numberOfTickets: 2, paymentMethod: PaymentMethod.CARD, amount: 50, qrCode: 'QR-EVT101-USR2', paidAt: '2026-07-02' },
  { id: 2, userId: 4, eventId: 103, numberOfTickets: 1, paymentMethod: PaymentMethod.PAYPAL, amount: 10, qrCode: 'QR-EVT103-USR4', paidAt: '2026-05-01' },
  { id: 3, userId: 10, eventId: 109, numberOfTickets: 2, paymentMethod: PaymentMethod.BANK_TRANSFER, amount: 24, qrCode: 'QR-EVT109-USR10', paidAt: '2026-10-01' },
  { id: 4, userId: 3, eventId: 110, numberOfTickets: 2, paymentMethod: PaymentMethod.CARD, amount: 16, qrCode: 'QR-EVT110-USR3', paidAt: '2026-11-13' },
  { id: 5, userId: 8, eventId: 104, numberOfTickets: 1, paymentMethod: PaymentMethod.CARD, amount: 15, qrCode: 'QR-EVT104-USR8', paidAt: '2026-09-02' },
];
