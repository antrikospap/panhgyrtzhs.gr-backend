import { PaymentMethod } from '../config/constants.js';

/**
 * @typedef {Object} Subscription
 * @property {number} id
 * @property {number} providerId - references users.js (role PROVIDER)
 * @property {boolean} isActive
 * @property {string} startDate - YYYY-MM-DD
 * @property {string} nextBillingDate - YYYY-MM-DD
 * @property {number} pricePerMonth
 * @property {string} paymentMethod - one of PaymentMethod
 */

/** @type {Subscription[]} */
export const subscriptions = [
  { id: 1, providerId: 5, isActive: true, startDate: '2026-01-10', nextBillingDate: '2026-12-10', pricePerMonth: 9.99, paymentMethod: PaymentMethod.CARD },
  { id: 2, providerId: 6, isActive: true, startDate: '2026-03-05', nextBillingDate: '2026-12-05', pricePerMonth: 9.99, paymentMethod: PaymentMethod.BANK_TRANSFER },
  { id: 3, providerId: 7, isActive: true, startDate: '2026-06-01', nextBillingDate: '2026-12-01', pricePerMonth: 9.99, paymentMethod: PaymentMethod.PAYPAL },
  { id: 4, providerId: 9, isActive: false, startDate: '2026-02-01', nextBillingDate: '2026-11-01', pricePerMonth: 9.99, paymentMethod: PaymentMethod.CARD },
  { id: 5, providerId: 5, isActive: false, startDate: '2025-01-10', nextBillingDate: '2025-06-10', pricePerMonth: 9.99, paymentMethod: PaymentMethod.CARD },
];
