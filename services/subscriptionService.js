import { subscriptions } from '../data/subscriptions.js';
import { users } from '../data/users.js';
import { SubscriptionRules, UserRole } from '../config/constants.js';
import { AppError } from '../middleware/errorHandler.js';
import { todayInGreece } from '../utils/helpers.js';
import { createIdSequence } from '../utils/ids.js';

const nextSubscriptionId = createIdSequence(subscriptions);

/**
 * Provider subscriptions (data/subscriptions.js). A provider has a history of subscriptions; the
 * current one is the most recently started. Paying starts a new one, the PUT cancels or reactivates
 * the current one.
 */

/**
 * @param {number} providerId
 * @throws {AppError} 404 when the id is not a PROVIDER account
 */
function assertProvider(providerId) {
  if (!users.some((u) => u.id === providerId && u.role === UserRole.PROVIDER)) {
    throw new AppError(`Provider ${providerId} not found.`, 404, 'NOT_FOUND');
  }
}

/**
 * @param {number} providerId
 * @returns {import('../data/subscriptions.js').Subscription|undefined}
 */
function currentSubscription(providerId) {
  return subscriptions
    .filter((s) => s.providerId === providerId)
    .sort((a, b) => (a.startDate === b.startDate ? b.id - a.id : a.startDate < b.startDate ? 1 : -1))[0];
}

/**
 * Same day one month later (YYYY-MM-DD), clamped to the month's last day (01-31 -> 02-28).
 * @param {string} isoDate
 * @returns {string}
 */
function oneMonthAfter(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

/**
 * GET /providers/{providerid}/subscription: returns the provider's current subscription, or null.
 * @param {number} providerId
 * @returns {import('../data/subscriptions.js').Subscription|null}
 * @throws {AppError} 404 not a provider
 */
export function getSubscription(providerId) {
  assertProvider(providerId);
  return currentSubscription(providerId) ?? null;
}

/**
 * POST /providers/{providerid}/subscription: pays for and starts a new monthly subscription.
 * @param {number} providerId
 * @param {string} paymentMethod - one of PaymentMethod (validated by the route)
 * @returns {import('../data/subscriptions.js').Subscription}
 * @throws {AppError} 404 not a provider; 409 SUBSCRIPTION_ALREADY_ACTIVE
 */
export function createSubscription(providerId, paymentMethod) {
  assertProvider(providerId);
  if (currentSubscription(providerId)?.isActive) {
    throw new AppError('This provider already has an active subscription.', 409, 'SUBSCRIPTION_ALREADY_ACTIVE');
  }

  const startDate = todayInGreece();
  const subscription = {
    id: nextSubscriptionId(),
    providerId,
    isActive: true,
    startDate,
    nextBillingDate: oneMonthAfter(startDate),
    pricePerMonth: SubscriptionRules.PRICE_PER_MONTH,
    paymentMethod,
  };
  subscriptions.push(subscription);
  return subscription;
}

/**
 * PUT /providers/{providerid}/subscription: cancels (isActive false) or reactivates (true) the current subscription.
 * @param {number} providerId
 * @param {boolean} isActive - validated by the route
 * @returns {import('../data/subscriptions.js').Subscription}
 * @throws {AppError} 404 not a provider or no subscription yet
 */
export function updateSubscription(providerId, isActive) {
  assertProvider(providerId);
  const subscription = currentSubscription(providerId);
  if (!subscription) {
    throw new AppError('This provider has no subscription yet. Pay for one first.', 404, 'NOT_FOUND');
  }
  subscription.isActive = isActive;
  return subscription;
}
