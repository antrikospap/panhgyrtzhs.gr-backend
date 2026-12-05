/**
 * Integration tests for provider subscriptions (data/subscriptions.js):
 *   - POST /providers/:providerid/subscription pays for a new monthly subscription;
 *   - PUT /providers/:providerid/subscription cancels or reactivates the current one.
 * Run with: npm test
 */
import { sessionCookieFor, sessionCookieForMockUser, startServer, apiClient } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { subscriptions } = await import('../data/subscriptions.js');
const { users } = await import('../data/users.js');

/** The provider's most recently started subscription. */
const current = (providerId) =>
  subscriptions
    .filter((s) => s.providerId === providerId)
    .sort((a, b) => (a.startDate === b.startDate ? b.id - a.id : a.startDate < b.startDate ? 1 : -1))[0];

let server;
let api;
let provider5;
let provider7;
let admin;
let user;

before(async () => {
  server = await startServer();
  api = apiClient(server.baseUrl);
  provider5 = await sessionCookieForMockUser(5);
  provider7 = await sessionCookieForMockUser(7);
  admin = await sessionCookieForMockUser(1);
  user = await sessionCookieForMockUser(2);
});

after(() => server.close());

describe('POST /providers/:providerid/subscription', () => {
  it('validates the body: paymentMethod is required, must be a known method, and nothing else is accepted (400)', async () => {
    const count = subscriptions.length;
    for (const body of [{}, { paymentMethod: 'BITCOIN' }, { paymentMethod: 'CARD', plan: 'GOLD' }]) {
      const res = await api('/providers/5/subscription', { method: 'POST', cookie: provider5, body });
      assert.equal(res.status, 400, `${JSON.stringify(body)} is rejected`);
    }
    assert.equal(subscriptions.length, count);
  });

  it('refuses a second payment while the current subscription is active (409)', async () => {
    assert.equal(current(5).isActive, true);
    const res = await api('/providers/5/subscription', { method: 'POST', cookie: provider5, body: { paymentMethod: 'CARD' } });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error, 'SUBSCRIPTION_ALREADY_ACTIVE');
  });

  it('starts and stores a new monthly subscription once the old one is cancelled (201)', async () => {
    const cancel = await api('/providers/5/subscription', { method: 'PUT', cookie: provider5, body: { isActive: false } });
    assert.equal(cancel.status, 200);

    const res = await api('/providers/5/subscription', { method: 'POST', cookie: provider5, body: { paymentMethod: 'PAYPAL' } });
    assert.equal(res.status, 201);
    const { data } = await res.json();
    assert.equal(data.providerId, 5);
    assert.equal(data.isActive, true);
    assert.equal(data.paymentMethod, 'PAYPAL');
    assert.equal(data.pricePerMonth, 9.99);
    assert.match(data.startDate, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(data.nextBillingDate > data.startDate);
    assert.equal(current(5).id, data.id, 'the new subscription is stored and is now the current one');
  });

  it('is closed to guests (401), plain users (403) and other providers (403)', async () => {
    const body = { paymentMethod: 'CARD' };
    assert.equal((await api('/providers/7/subscription', { method: 'POST', body })).status, 401);
    assert.equal((await api('/providers/7/subscription', { method: 'POST', cookie: user, body })).status, 403);
    assert.equal((await api('/providers/7/subscription', { method: 'POST', cookie: provider5, body })).status, 403);
  });
});

describe('PUT /providers/:providerid/subscription', () => {
  it('requires isActive as a boolean and nothing else (400)', async () => {
    for (const body of [{}, { isActive: 'no' }, { isActive: true, plan: 'GOLD' }]) {
      const res = await api('/providers/7/subscription', { method: 'PUT', cookie: provider7, body });
      assert.equal(res.status, 400, `${JSON.stringify(body)} is rejected`);
    }
  });

  it('cancels and reactivates the current subscription, and the change is stored (200)', async () => {
    const cancel = await api('/providers/7/subscription', { method: 'PUT', cookie: provider7, body: { isActive: false } });
    assert.equal(cancel.status, 200);
    assert.equal(current(7).isActive, false);

    const reactivate = await api('/providers/7/subscription', { method: 'PUT', cookie: provider7, body: { isActive: true } });
    assert.equal(reactivate.status, 200);
    assert.equal(current(7).isActive, true);
  });

  it('lets an admin manage a provider subscription, and answers 404 for an id that is not a provider', async () => {
    assert.equal((await api('/providers/6/subscription', { method: 'PUT', cookie: admin, body: { isActive: false } })).status, 200);
    assert.equal(current(6).isActive, false);
    assert.equal((await api('/providers/2/subscription', { method: 'PUT', cookie: admin, body: { isActive: false } })).status, 404);
  });

  it('GET /providers/:providerid/subscription returns the current subscription', async () => {
    const res = await api('/providers/7/subscription', { cookie: provider7 });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.providerId, 7);
    assert.equal(body.data.isActive, true);
  });

  it('answers 404 NOT_FOUND when a provider with no subscription calls PUT /providers/:providerid/subscription', async () => {
    users.push({
      id: 9505,
      username: 'test_9505',
      email: 'test-9505@example.gr',
      role: 'PROVIDER',
      isBanned: false,
    });
    const noSubCookie = await sessionCookieFor({ id: '9505', role: 'PROVIDER' });

    const getRes = await api('/providers/9505/subscription', { cookie: noSubCookie });
    assert.equal(getRes.status, 200);
    assert.equal((await getRes.json()).data, null);

    const putRes = await api('/providers/9505/subscription', {
      method: 'PUT',
      cookie: noSubCookie,
      body: { isActive: false },
    });
    assert.equal(putRes.status, 404);
    const body = await putRes.json();
    assert.equal(body.error, 'NOT_FOUND');
    assert.match(body.message, /no subscription yet/i);
  });
});
