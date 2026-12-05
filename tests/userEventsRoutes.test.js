/**
 * Integration tests for the user-event routes (/users/:userid/...): my events, interest,
 * reservation, payment, rating and recommendations.
 *   - every path is gated for every method: guest 401, another account 403, a provider or an admin
 *     403 (only USER accounts have "my events"), a banned account 403;
 *   - unsupported methods get 405 with an Allow header;
 *   - ids and bodies are validated at the route (400), unknown body fields are refused (400).
 * Run with: npm test
 */
import { authDb, sessionCookieFor, sessionCookieForMockUser, startServer, apiClient } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { events } = await import('../data/events.js');
const { interests } = await import('../data/interests.js');
const { ratings } = await import('../data/ratings.js');
const { reservations } = await import('../data/reservations.js');
const { payments } = await import('../data/payments.js');

/** A published event far in the future and one in the past, owned by provider 5. */
const UPCOMING_ID = 9901;
const PAST_ID = 9902;
const MY_EVENTS_ID = 9903;
const PENDING_ID = 9904;
const REJECTED_ID = 9905;
const INTEREST_ID = 9906;
const DUP_RESERVE_ID = 9907;
const RERATE_ID = 9908;
const testEvent = (eventID, date, status = 'APPROVED') => ({
  eventID,
  eventTitle: `Test event ${eventID}`,
  providerId: 5,
  provider: 'Δήμος Θεσσαλονίκης',
  description: '',
  date,
  time: '20:00',
  imgEvent: 'https://panhgyrtzhs.gr/images/events/test.jpg',
  location: 'Test',
  region: 'Θεσσαλονίκη',
  price: 10,
  capacity: 100,
  ticketsSold: 0,
  rating: 0,
  category: 'MUSIC',
  status,
});

const USER_ID = '9101';
const OTHER_USER_ID = '9102';
const BANNED_USER_ID = '9103';

let server;
let api;
let user;
let otherUser;
let bannedUser;
let provider5;
let admin;

before(async () => {
  events.push(
    testEvent(UPCOMING_ID, '2099-06-01'),
    testEvent(PAST_ID, '2000-01-01'),
    testEvent(MY_EVENTS_ID, '2099-06-01'),
    testEvent(PENDING_ID, '2099-06-01', 'PENDING'),
    testEvent(REJECTED_ID, '2000-01-01', 'REJECTED'),
    testEvent(INTEREST_ID, '2099-06-01'),
    testEvent(DUP_RESERVE_ID, '2099-06-01'),
    testEvent(RERATE_ID, '2000-01-01'),
  );
  server = await startServer();
  api = apiClient(server.baseUrl);
  user = await sessionCookieFor({ id: USER_ID, role: 'USER' });
  otherUser = await sessionCookieFor({ id: OTHER_USER_ID, role: 'USER' });
  bannedUser = await sessionCookieFor({ id: BANNED_USER_ID, role: 'USER' });
  // Banned after the session exists: requireAuth must refuse it on the next request.
  authDb.user.find((u) => u.id === BANNED_USER_ID).isBanned = true;
  provider5 = await sessionCookieForMockUser(5);
  admin = await sessionCookieForMockUser(1);
});

after(() => server.close());

/** Every route of the router, with a valid request for it. */
const routes = (id) => [
  { method: 'GET', path: `/users/${id}/my-events` },
  { method: 'POST', path: `/users/${id}/my-events`, body: { eventId: UPCOMING_ID, status: 'INTERESTED' } },
  { method: 'PUT', path: `/users/${id}/events/${UPCOMING_ID}`, body: { interest: true } },
  { method: 'POST', path: `/users/${id}/events/${UPCOMING_ID}/payment`, body: { numberOfTickets: 1, paymentMethod: 'CARD' } },
  { method: 'POST', path: `/users/${id}/events/${UPCOMING_ID}/reservation`, body: { numberOfTickets: 1 } },
  { method: 'PUT', path: `/users/${id}/past-events/${PAST_ID}`, body: { rating: 4 } },
  { method: 'GET', path: `/users/${id}/recommendations/events` },
];

describe('access to /users/:userid/... (every route)', () => {
  it('refuses a guest (401)', async () => {
    for (const { method, path, body } of routes(USER_ID)) {
      assert.equal((await api(path, { method, body })).status, 401, `${method} ${path}`);
    }
  });

  it("refuses another user's account (403 FORBIDDEN)", async () => {
    for (const { method, path, body } of routes(USER_ID)) {
      const res = await api(path, { method, body, cookie: otherUser });
      assert.equal(res.status, 403, `${method} ${path}`);
      assert.equal((await res.json()).error, 'FORBIDDEN');
    }
  });

  it('refuses a provider and an admin, even on their own id (403 FORBIDDEN)', async () => {
    for (const [cookie, id] of [[provider5, 5], [admin, 1]]) {
      for (const { method, path, body } of routes(id)) {
        const res = await api(path, { method, body, cookie });
        assert.equal(res.status, 403, `${method} ${path}`);
        assert.equal((await res.json()).error, 'FORBIDDEN');
      }
    }
  });

  it('refuses a banned account (403 ACCOUNT_BANNED)', async () => {
    const res = await api(`/users/${BANNED_USER_ID}/my-events`, { cookie: bannedUser });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error, 'ACCOUNT_BANNED');
  });

  it('marks every response private (Cache-Control: no-store)', async () => {
    const res = await api(`/users/${USER_ID}/my-events`, { cookie: user });
    assert.equal(res.headers.get('cache-control'), 'no-store');
  });
});

describe('unsupported methods (405)', () => {
  const cases = [
    ['PATCH', `/users/${USER_ID}/my-events`, 'GET, HEAD, POST'],
    ['DELETE', `/users/${USER_ID}/events/${UPCOMING_ID}`, 'PUT'],
    ['GET', `/users/${USER_ID}/events/${UPCOMING_ID}/payment`, 'POST'],
    ['PUT', `/users/${USER_ID}/events/${UPCOMING_ID}/reservation`, 'POST'],
    ['POST', `/users/${USER_ID}/past-events/${PAST_ID}`, 'PUT'],
    ['DELETE', `/users/${USER_ID}/recommendations/events`, 'GET, HEAD'],
  ];
  for (const [method, path, allow] of cases) {
    it(`${method} ${path} -> 405 with Allow: ${allow}`, async () => {
      const res = await api(path, { method, cookie: user });
      assert.equal(res.status, 405);
      assert.equal(res.headers.get('allow'), allow);
      assert.equal((await res.json()).error, 'METHOD_NOT_ALLOWED');
    });
  }

  it('still answers 401 to a guest first (the gate runs before the 405)', async () => {
    assert.equal((await api(`/users/${USER_ID}/my-events`, { method: 'PATCH' })).status, 401);
  });
});

describe('route validation (400 VALIDATION_ERROR)', () => {
  const invalid = [
    ['a non-numeric event id', 'POST', `/users/${USER_ID}/events/abc/reservation`, { numberOfTickets: 1 }],
    ['event id 0', 'PUT', `/users/${USER_ID}/events/0`, { interest: true }],
    ['an unknown body field', 'POST', `/users/${USER_ID}/events/${UPCOMING_ID}/reservation`, { numberOfTickets: 1, vip: true }],
    ['a missing body field', 'PUT', `/users/${USER_ID}/events/${UPCOMING_ID}`, {}],
    ['interest as a string', 'PUT', `/users/${USER_ID}/events/${UPCOMING_ID}`, { interest: 'yes' }],
    ['numberOfTickets 0', 'POST', `/users/${USER_ID}/events/${UPCOMING_ID}/reservation`, { numberOfTickets: 0 }],
    ['11 tickets (more than the per-user cap)', 'POST', `/users/${USER_ID}/events/${UPCOMING_ID}/reservation`, { numberOfTickets: 11 }],
    ['11 tickets in a payment', 'POST', `/users/${USER_ID}/events/${UPCOMING_ID}/payment`, { numberOfTickets: 11, paymentMethod: 'CARD' }],
    ['numberOfTickets as a string', 'POST', `/users/${USER_ID}/events/${UPCOMING_ID}/reservation`, { numberOfTickets: '2' }],
    ['an unknown payment method', 'POST', `/users/${USER_ID}/events/${UPCOMING_ID}/payment`, { numberOfTickets: 1, paymentMethod: 'CASH' }],
    ['a rating of 6', 'PUT', `/users/${USER_ID}/past-events/${PAST_ID}`, { rating: 6 }],
    ['a rating of 3.5', 'PUT', `/users/${USER_ID}/past-events/${PAST_ID}`, { rating: 3.5 }],
    ['eventId as a string', 'POST', `/users/${USER_ID}/my-events`, { eventId: String(UPCOMING_ID), status: 'INTERESTED' }],
    ['an unknown my-events status', 'POST', `/users/${USER_ID}/my-events`, { eventId: UPCOMING_ID, status: 'GOING' }],
  ];
  for (const [label, method, path, body] of invalid) {
    it(`refuses ${label}`, async () => {
      const before = reservations.length;
      const res = await api(path, { method, body, cookie: user });
      assert.equal(res.status, 400);
      assert.equal((await res.json()).error, 'VALIDATION_ERROR');
      assert.equal(reservations.length, before, 'nothing was stored');
    });
  }
});

describe('the account owner (USER) can use every route', () => {
  it('declares interest, reserves, sees the event in my-events and rates a past event', async () => {
    const interest = await api(`/users/${USER_ID}/events/${UPCOMING_ID}`, { method: 'PUT', cookie: user, body: { interest: true } });
    assert.equal(interest.status, 200);

    const reserve = await api(`/users/${USER_ID}/events/${UPCOMING_ID}/reservation`, {
      method: 'POST', cookie: user, body: { numberOfTickets: 2 },
    });
    assert.equal(reserve.status, 201);
    assert.equal((await reserve.json()).data.numberOfTickets, 2);

    const mine = await (await api(`/users/${USER_ID}/my-events`, { cookie: user })).json();
    assert.equal(mine.data.find((e) => e.eventID === UPCOMING_ID)?.myEventStatus, 'RESERVED');

    // Rating needs earlier activity on the (past) event: a payment (an unpaid reservation lapses).
    payments.push({
      id: 99001, userId: Number(USER_ID), eventId: PAST_ID, numberOfTickets: 1, paymentMethod: 'CARD', amount: 10, qrCode: 'QR-TEST', paidAt: '1999-12-31',
    });
    const rate = await api(`/users/${USER_ID}/past-events/${PAST_ID}`, { method: 'PUT', cookie: user, body: { rating: 4 } });
    assert.equal(rate.status, 200);
    assert.equal((await rate.json()).data.averageRating, 4);

    const recommended = await api(`/users/${USER_ID}/recommendations/events`, { cookie: user });
    assert.equal(recommended.status, 200);
  });

  it('pays for tickets (201) and the payment replaces the reservation', async () => {
    const pay = await api(`/users/${USER_ID}/events/${UPCOMING_ID}/payment`, {
      method: 'POST', cookie: user, body: { numberOfTickets: 2, paymentMethod: 'CARD' },
    });
    assert.equal(pay.status, 201);
    assert.equal((await pay.json()).data.amount, 20);
    assert.ok(!reservations.some((r) => r.userId === Number(USER_ID) && r.eventId === UPCOMING_ID));
  });

  it('keeps the business rules of the service (409 when paying twice)', async () => {
    const again = await api(`/users/${USER_ID}/events/${UPCOMING_ID}/payment`, {
      method: 'POST', cookie: user, body: { numberOfTickets: 1, paymentMethod: 'CARD' },
    });
    assert.equal(again.status, 409);
  });
});

describe('POST /users/:userid/my-events (end-to-end)', () => {
  it('adds an event as INTERESTED and reflects it in GET /my-events', async () => {
    const res = await api(`/users/${USER_ID}/my-events`, {
      method: 'POST', cookie: user, body: { eventId: MY_EVENTS_ID, status: 'INTERESTED' },
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.deepEqual(body.data, { eventId: MY_EVENTS_ID, status: 'INTERESTED' });

    const mine = await (await api(`/users/${USER_ID}/my-events`, { cookie: user })).json();
    assert.equal(mine.data.find((e) => e.eventID === MY_EVENTS_ID)?.myEventStatus, 'INTERESTED');
  });

  it('refuses RESERVED before reserving and PURCHASED before paying (400 VALIDATION_ERROR)', async () => {
    const reservedRes = await api(`/users/${USER_ID}/my-events`, {
      method: 'POST', cookie: user, body: { eventId: MY_EVENTS_ID, status: 'RESERVED' },
    });
    assert.equal(reservedRes.status, 400);
    const reservedBody = await reservedRes.json();
    assert.equal(reservedBody.error, 'VALIDATION_ERROR');
    assert.match(reservedBody.message, /Reserve the event first/i);

    const purchasedRes = await api(`/users/${USER_ID}/my-events`, {
      method: 'POST', cookie: user, body: { eventId: MY_EVENTS_ID, status: 'PURCHASED' },
    });
    assert.equal(purchasedRes.status, 400);
    const purchasedBody = await purchasedRes.json();
    assert.equal(purchasedBody.error, 'VALIDATION_ERROR');
    assert.match(purchasedBody.message, /Complete payment first/i);
  });

  it('accepts RESERVED after reserving and PURCHASED after paying (201)', async () => {
    const reserve = await api(`/users/${USER_ID}/events/${MY_EVENTS_ID}/reservation`, {
      method: 'POST', cookie: user, body: { numberOfTickets: 1 },
    });
    assert.equal(reserve.status, 201);

    const markReserved = await api(`/users/${USER_ID}/my-events`, {
      method: 'POST', cookie: user, body: { eventId: MY_EVENTS_ID, status: 'RESERVED' },
    });
    assert.equal(markReserved.status, 201);
    assert.deepEqual((await markReserved.json()).data, { eventId: MY_EVENTS_ID, status: 'RESERVED' });

    const pay = await api(`/users/${USER_ID}/events/${MY_EVENTS_ID}/payment`, {
      method: 'POST', cookie: user, body: { numberOfTickets: 1, paymentMethod: 'CARD' },
    });
    assert.equal(pay.status, 201);

    const markPurchased = await api(`/users/${USER_ID}/my-events`, {
      method: 'POST', cookie: user, body: { eventId: MY_EVENTS_ID, status: 'PURCHASED' },
    });
    assert.equal(markPurchased.status, 201);
    assert.deepEqual((await markPurchased.json()).data, { eventId: MY_EVENTS_ID, status: 'PURCHASED' });
  });
});

describe('user-events business rules', () => {
  it('returns 404 NOT_FOUND for unpublished (PENDING / REJECTED) events', async () => {
    const unpublishedCalls = [
      ['PUT', `/users/${USER_ID}/events/${PENDING_ID}`, { interest: true }],
      ['POST', `/users/${USER_ID}/my-events`, { eventId: PENDING_ID, status: 'INTERESTED' }],
      ['POST', `/users/${USER_ID}/events/${PENDING_ID}/reservation`, { numberOfTickets: 1 }],
      ['POST', `/users/${USER_ID}/events/${PENDING_ID}/payment`, { numberOfTickets: 1, paymentMethod: 'CARD' }],
      ['PUT', `/users/${USER_ID}/past-events/${REJECTED_ID}`, { rating: 4 }],
    ];
    for (const [method, path, body] of unpublishedCalls) {
      const res = await api(path, { method, cookie: user, body });
      assert.equal(res.status, 404, `${method} ${path}`);
      assert.equal((await res.json()).error, 'NOT_FOUND');
    }
  });

  it('updates the existing interest row when withdrawing and re-declaring interest', async () => {
    const first = await api(`/users/${USER_ID}/events/${INTEREST_ID}`, {
      method: 'PUT', cookie: user, body: { interest: true },
    });
    assert.equal(first.status, 200);
    assert.equal((await first.json()).data.interested, true);
    let mine = await (await api(`/users/${USER_ID}/my-events`, { cookie: user })).json();
    assert.equal(mine.data.find((e) => e.eventID === INTEREST_ID)?.myEventStatus, 'INTERESTED');

    const withdraw = await api(`/users/${USER_ID}/events/${INTEREST_ID}`, {
      method: 'PUT', cookie: user, body: { interest: false },
    });
    assert.equal(withdraw.status, 200);
    assert.equal((await withdraw.json()).data.interested, false);
    mine = await (await api(`/users/${USER_ID}/my-events`, { cookie: user })).json();
    assert.equal(mine.data.find((e) => e.eventID === INTEREST_ID), undefined);

    const redeclare = await api(`/users/${USER_ID}/events/${INTEREST_ID}`, {
      method: 'PUT', cookie: user, body: { interest: true },
    });
    assert.equal(redeclare.status, 200);
    assert.equal((await redeclare.json()).data.interested, true);
    mine = await (await api(`/users/${USER_ID}/my-events`, { cookie: user })).json();
    assert.equal(mine.data.find((e) => e.eventID === INTEREST_ID)?.myEventStatus, 'INTERESTED');
    assert.equal(interests.filter((i) => i.userId === Number(USER_ID) && i.eventId === INTEREST_ID).length, 1);
  });

  it('refuses a duplicate reservation when the user already reserved or paid (409 CONFLICT)', async () => {
    const firstReserve = await api(`/users/${USER_ID}/events/${DUP_RESERVE_ID}/reservation`, {
      method: 'POST', cookie: user, body: { numberOfTickets: 1 },
    });
    assert.equal(firstReserve.status, 201);

    const dupReserve = await api(`/users/${USER_ID}/events/${DUP_RESERVE_ID}/reservation`, {
      method: 'POST', cookie: user, body: { numberOfTickets: 1 },
    });
    assert.equal(dupReserve.status, 409);
    assert.equal((await dupReserve.json()).error, 'CONFLICT');

    const pay = await api(`/users/${USER_ID}/events/${DUP_RESERVE_ID}/payment`, {
      method: 'POST', cookie: user, body: { numberOfTickets: 1, paymentMethod: 'CARD' },
    });
    assert.equal(pay.status, 201);

    const reserveAfterPay = await api(`/users/${USER_ID}/events/${DUP_RESERVE_ID}/reservation`, {
      method: 'POST', cookie: user, body: { numberOfTickets: 1 },
    });
    assert.equal(reserveAfterPay.status, 409);
    assert.equal((await reserveAfterPay.json()).error, 'CONFLICT');
  });

  it('overwrites an existing rating when re-rating a past event instead of duplicating it', async () => {
    payments.push({
      id: 99002, userId: Number(USER_ID), eventId: RERATE_ID, numberOfTickets: 1, paymentMethod: 'CARD', amount: 10, qrCode: 'QR-RERATE', paidAt: '1999-12-31',
    });

    const firstRate = await api(`/users/${USER_ID}/past-events/${RERATE_ID}`, {
      method: 'PUT', cookie: user, body: { rating: 2 },
    });
    assert.equal(firstRate.status, 200);
    const firstData = (await firstRate.json()).data;
    assert.equal(firstData.rating, 2);
    assert.equal(firstData.averageRating, 2);

    const secondRate = await api(`/users/${USER_ID}/past-events/${RERATE_ID}`, {
      method: 'PUT', cookie: user, body: { rating: 5 },
    });
    assert.equal(secondRate.status, 200);
    const secondData = (await secondRate.json()).data;
    assert.equal(secondData.rating, 5);
    assert.equal(secondData.averageRating, 5);

    assert.equal(ratings.filter((r) => r.userId === Number(USER_ID) && r.eventId === RERATE_ID).length, 1);
  });
});
