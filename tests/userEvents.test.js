/**
 * Integration tests for the user-actions-on-events endpoints:
 *   GET/POST /users/:userid/my-events, PUT /users/:userid/events/:eventid,
 *   POST .../reservation, POST .../payment, PUT /users/:userid/past-events/:eventid,
 *   GET /users/:userid/recommendations/events.
 * The tests create their own APPROVED events with dates computed from "today", so they do not
 * depend on the mock events' fixed dates.
 * Run with: npm test
 */
import { authDb, sessionCookieForMockUser, startServer, apiClient } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { events } = await import('../data/events.js');
const { interests } = await import('../data/interests.js');
const { payments } = await import('../data/payments.js');
const { ratings } = await import('../data/ratings.js');
const { reservations } = await import('../data/reservations.js');

const athens = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Athens' });
function dateIn(days) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return athens.format(d);
}

let nextId = Math.max(...events.map((e) => e.eventID)) + 1000;
function makeEvent(overrides = {}) {
  const template = events.find((e) => e.status === 'APPROVED');
  const event = {
    ...template,
    eventID: nextId++,
    status: 'APPROVED',
    date: dateIn(30),
    price: 10,
    capacity: 10,
    ticketsSold: 0,
    rating: 0,
    category: template.category,
    ...overrides,
  };
  events.push(event);
  return event;
}

const otherCategory = (category) => (category === 'OTHER' ? 'MUSIC' : 'OTHER');

let server;
let api;
let user2;
let user3;
let user4;
let user10;
let provider;
let admin;
let bannedUser;

before(async () => {
  server = await startServer();
  api = apiClient(server.baseUrl);
  user2 = await sessionCookieForMockUser(2);
  user3 = await sessionCookieForMockUser(3);
  user4 = await sessionCookieForMockUser(4);
  user10 = await sessionCookieForMockUser(10);
  provider = await sessionCookieForMockUser(5);
  admin = await sessionCookieForMockUser(1);
  // User 8 is banned in the mock data and cannot log in. Unban just long enough to get a session,
  // then ban again: the guard reads the ban status from the session's auth account.
  const bannedAccount = authDb.user.find((u) => u.id === '8');
  bannedAccount.isBanned = false;
  bannedUser = await sessionCookieForMockUser(8);
  bannedAccount.isBanned = true;
});

after(() => server.close());

describe('access guards on every user-event route', () => {
  const routes = (eventId) => [
    ['GET', '/users/2/my-events', undefined],
    ['POST', '/users/2/my-events', { eventId, status: 'INTERESTED' }],
    ['PUT', `/users/2/events/${eventId}`, { interest: true }],
    ['POST', `/users/2/events/${eventId}/reservation`, { numberOfTickets: 1 }],
    ['POST', `/users/2/events/${eventId}/payment`, { numberOfTickets: 1, paymentMethod: 'CARD' }],
    ['PUT', `/users/2/past-events/${eventId}`, { rating: 5 }],
    ['GET', '/users/2/recommendations/events', undefined],
  ];

  it('rejects guests (401)', async () => {
    const event = makeEvent();
    for (const [method, path, body] of routes(event.eventID)) {
      assert.equal((await api(path, { method, body })).status, 401, `${method} ${path}`);
    }
  });

  it("rejects another user's id (403)", async () => {
    const event = makeEvent();
    for (const [method, path, body] of routes(event.eventID)) {
      assert.equal((await api(path, { method, body, cookie: user3 })).status, 403, `${method} ${path}`);
    }
  });

  it('rejects providers and admins acting on their own id (403)', async () => {
    const event = makeEvent();
    assert.equal((await api('/users/5/my-events', { cookie: provider })).status, 403);
    assert.equal((await api('/users/1/my-events', { cookie: admin })).status, 403);
    assert.equal(
      (await api(`/users/5/events/${event.eventID}/reservation`, {
        method: 'POST', cookie: provider, body: { numberOfTickets: 1 },
      })).status,
      403,
    );
  });

  it('rejects a banned user (403)', async () => {
    assert.equal((await api('/users/8/my-events', { cookie: bannedUser })).status, 403);
    assert.equal((await api('/users/8/recommendations/events', { cookie: bannedUser })).status, 403);
  });

  it('rejects invalid ids: another account in :userid (403), a bad event id (400)', async () => {
    // The owner check runs before validation, so an id that is not the user's own is simply forbidden.
    assert.equal((await api('/users/abc/my-events', { cookie: user2 })).status, 403);
    assert.equal((await api('/users/0/my-events', { cookie: user2 })).status, 403);
    assert.equal((await api('/users/2/events/abc', { method: 'PUT', cookie: user2, body: { interest: true } })).status, 400);
    assert.equal(
      (await api('/users/2/events/1.5/reservation', { method: 'POST', cookie: user2, body: { numberOfTickets: 1 } })).status,
      400,
    );
    assert.equal(
      (await api('/users/2/my-events', { method: 'POST', cookie: user2, body: { eventId: 'x', status: 'INTERESTED' } })).status,
      400,
    );
  });
});

describe('PUT /users/:userid/events/:eventid (interest)', () => {
  it('saves interest and lists the event in my-events as INTERESTED', async () => {
    const event = makeEvent();
    const res = await api(`/users/2/events/${event.eventID}`, { method: 'PUT', cookie: user2, body: { interest: true } });
    assert.equal(res.status, 200);
    assert.ok(interests.some((i) => i.userId === 2 && i.eventId === event.eventID && i.interested === true));

    const mine = (await (await api('/users/2/my-events', { cookie: user2 })).json()).data;
    const entry = mine.find((e) => e.eventID === event.eventID);
    assert.equal(entry.myEventStatus, 'INTERESTED');
  });

  it('removes interest with interest:false', async () => {
    const event = makeEvent();
    await api(`/users/2/events/${event.eventID}`, { method: 'PUT', cookie: user2, body: { interest: true } });
    const res = await api(`/users/2/events/${event.eventID}`, { method: 'PUT', cookie: user2, body: { interest: false } });
    assert.equal(res.status, 200);
    const mine = (await (await api('/users/2/my-events', { cookie: user2 })).json()).data;
    assert.equal(mine.some((e) => e.eventID === event.eventID), false);
  });

  it('accepts interest:false for an event never marked (no entry is stored)', async () => {
    const event = makeEvent();
    const res = await api(`/users/2/events/${event.eventID}`, { method: 'PUT', cookie: user2, body: { interest: false } });
    assert.equal(res.status, 200);
    assert.equal(interests.some((i) => i.eventId === event.eventID), false);
  });

  it('requires a boolean interest (400)', async () => {
    const event = makeEvent();
    for (const body of [{}, { interest: 'true' }, { interest: 1 }]) {
      const res = await api(`/users/2/events/${event.eventID}`, { method: 'PUT', cookie: user2, body });
      assert.equal(res.status, 400);
    }
  });

  it('rejects interest in a past event (400) but still allows removing it', async () => {
    const past = makeEvent({ date: dateIn(-3) });
    const res = await api(`/users/2/events/${past.eventID}`, { method: 'PUT', cookie: user2, body: { interest: true } });
    assert.equal(res.status, 400);
    const remove = await api(`/users/2/events/${past.eventID}`, { method: 'PUT', cookie: user2, body: { interest: false } });
    assert.equal(remove.status, 200);
  });

  it('returns 404 for unknown and non-approved events', async () => {
    const pending = makeEvent({ status: 'PENDING' });
    assert.equal((await api('/users/2/events/99999999', { method: 'PUT', cookie: user2, body: { interest: true } })).status, 404);
    assert.equal((await api(`/users/2/events/${pending.eventID}`, { method: 'PUT', cookie: user2, body: { interest: true } })).status, 404);
  });
});

describe('POST /users/:userid/my-events', () => {
  it('INTERESTED saves interest and returns 201', async () => {
    const event = makeEvent();
    const res = await api('/users/3/my-events', {
      method: 'POST', cookie: user3, body: { eventId: event.eventID, status: 'INTERESTED' },
    });
    assert.equal(res.status, 201);
    assert.deepEqual((await res.json()).data, { eventId: event.eventID, status: 'INTERESTED' });
    assert.ok(interests.some((i) => i.userId === 3 && i.eventId === event.eventID && i.interested));
  });

  it('RESERVED needs an existing reservation, PURCHASED an existing payment (400)', async () => {
    const event = makeEvent();
    const body = (status) => ({ eventId: event.eventID, status });
    const reserved = await api('/users/3/my-events', { method: 'POST', cookie: user3, body: body('RESERVED') });
    assert.equal(reserved.status, 400);
    assert.match((await reserved.json()).message, /Reserve the event first/);
    const purchased = await api('/users/3/my-events', { method: 'POST', cookie: user3, body: body('PURCHASED') });
    assert.equal(purchased.status, 400);
    assert.match((await purchased.json()).message, /Complete payment first/);

    await api(`/users/3/events/${event.eventID}/reservation`, { method: 'POST', cookie: user3, body: { numberOfTickets: 1 } });
    const ok = await api('/users/3/my-events', { method: 'POST', cookie: user3, body: body('RESERVED') });
    assert.equal(ok.status, 201);
  });

  it('PURCHASED succeeds after paying', async () => {
    const event = makeEvent();
    await api(`/users/3/events/${event.eventID}/payment`, {
      method: 'POST', cookie: user3, body: { numberOfTickets: 1, paymentMethod: 'PAYPAL' },
    });
    const res = await api('/users/3/my-events', {
      method: 'POST', cookie: user3, body: { eventId: event.eventID, status: 'PURCHASED' },
    });
    assert.equal(res.status, 201);
    assert.deepEqual((await res.json()).data, { eventId: event.eventID, status: 'PURCHASED' });
  });

  it('rejects an unknown status (400) and an unknown event (404)', async () => {
    const event = makeEvent();
    const bad = await api('/users/3/my-events', { method: 'POST', cookie: user3, body: { eventId: event.eventID, status: 'MAYBE' } });
    assert.equal(bad.status, 400);
    const missingStatus = await api('/users/3/my-events', { method: 'POST', cookie: user3, body: { eventId: event.eventID } });
    assert.equal(missingStatus.status, 400);
    const missing = await api('/users/3/my-events', { method: 'POST', cookie: user3, body: { eventId: 99999999, status: 'INTERESTED' } });
    assert.equal(missing.status, 404);
    const noBody = await api('/users/3/my-events', { method: 'POST', cookie: user3 });
    assert.equal(noBody.status, 400);
  });
});

describe('GET /users/:userid/my-events', () => {
  it('returns only the user’s own approved events, with the strongest status winning', async () => {
    const interestedOnly = makeEvent();
    const reservedEvent = makeEvent();
    const paidEvent = makeEvent();
    const pending = makeEvent();
    const untouched = makeEvent();

    await api(`/users/4/events/${interestedOnly.eventID}`, { method: 'PUT', cookie: user4, body: { interest: true } });
    await api(`/users/4/events/${reservedEvent.eventID}`, { method: 'PUT', cookie: user4, body: { interest: true } });
    await api(`/users/4/events/${reservedEvent.eventID}/reservation`, { method: 'POST', cookie: user4, body: { numberOfTickets: 2 } });
    await api(`/users/4/events/${paidEvent.eventID}`, { method: 'PUT', cookie: user4, body: { interest: true } });
    await api(`/users/4/events/${paidEvent.eventID}/payment`, {
      method: 'POST', cookie: user4, body: { numberOfTickets: 1, paymentMethod: 'CARD' },
    });
    // A saved event that later stops being approved must disappear from the list.
    await api(`/users/4/events/${pending.eventID}`, { method: 'PUT', cookie: user4, body: { interest: true } });
    pending.status = 'PENDING';

    const res = await api('/users/4/my-events', { cookie: user4 });
    assert.equal(res.status, 200);
    const data = (await res.json()).data;
    const status = (event) => data.find((e) => e.eventID === event.eventID)?.myEventStatus;
    assert.equal(status(interestedOnly), 'INTERESTED');
    assert.equal(status(reservedEvent), 'RESERVED');
    assert.equal(status(paidEvent), 'PURCHASED');
    assert.equal(status(pending), undefined);
    assert.equal(status(untouched), undefined);

    // Another user sees none of these.
    const other = (await (await api('/users/10/my-events', { cookie: user10 })).json()).data;
    assert.equal(other.some((e) => e.eventID === interestedOnly.eventID), false);
  });
});

describe('POST /users/:userid/events/:eventid/reservation', () => {
  it('creates a reservation (201) with the requested number of tickets', async () => {
    const event = makeEvent();
    const res = await api(`/users/2/events/${event.eventID}/reservation`, {
      method: 'POST', cookie: user2, body: { numberOfTickets: 3 },
    });
    assert.equal(res.status, 201);
    const data = (await res.json()).data;
    assert.equal(data.userId, 2);
    assert.equal(data.eventId, event.eventID);
    assert.equal(data.numberOfTickets, 3);
    assert.ok(Date.parse(data.reservedAt) <= Date.now(), 'reservedAt is a past timestamp');
    assert.ok(Date.parse(data.expiresAt) > Date.now(), 'the hold has not lapsed yet');
    assert.ok(reservations.includes(reservations.find((r) => r.id === data.id)));
  });

  it('validates numberOfTickets (400)', async () => {
    const event = makeEvent();
    for (const numberOfTickets of [undefined, 0, -1, 1.5, '2', null]) {
      const res = await api(`/users/2/events/${event.eventID}/reservation`, {
        method: 'POST', cookie: user2, body: { numberOfTickets },
      });
      assert.equal(res.status, 400, `numberOfTickets=${JSON.stringify(numberOfTickets)}`);
    }
    assert.equal(reservations.some((r) => r.eventId === event.eventID), false);
  });

  it('rejects past and already started events (400) but allows one later today', async () => {
    const past = makeEvent({ date: dateIn(-1) });
    const started = makeEvent({ date: dateIn(0), time: '00:00' });
    const laterToday = makeEvent({ date: dateIn(0), time: '23:59' });
    const reserve = (event) => api(`/users/2/events/${event.eventID}/reservation`, {
      method: 'POST', cookie: user2, body: { numberOfTickets: 1 },
    });
    assert.equal((await reserve(past)).status, 400);
    assert.equal((await reserve(started)).status, 400);
    assert.equal((await reserve(laterToday)).status, 201);
  });

  it('returns 404 for unknown or non-approved events', async () => {
    const pending = makeEvent({ status: 'REJECTED' });
    assert.equal((await api('/users/2/events/99999999/reservation', { method: 'POST', cookie: user2, body: { numberOfTickets: 1 } })).status, 404);
    assert.equal((await api(`/users/2/events/${pending.eventID}/reservation`, { method: 'POST', cookie: user2, body: { numberOfTickets: 1 } })).status, 404);
  });

  it('rejects a second reservation for the same event (409)', async () => {
    const event = makeEvent();
    const url = `/users/2/events/${event.eventID}/reservation`;
    assert.equal((await api(url, { method: 'POST', cookie: user2, body: { numberOfTickets: 1 } })).status, 201);
    const again = await api(url, { method: 'POST', cookie: user2, body: { numberOfTickets: 1 } });
    assert.equal(again.status, 409);
    assert.equal(reservations.filter((r) => r.userId === 2 && r.eventId === event.eventID).length, 1);
  });

  it('rejects a reservation after the user has already paid (409)', async () => {
    const event = makeEvent();
    await api(`/users/2/events/${event.eventID}/payment`, {
      method: 'POST', cookie: user2, body: { numberOfTickets: 1, paymentMethod: 'CARD' },
    });
    const res = await api(`/users/2/events/${event.eventID}/reservation`, {
      method: 'POST', cookie: user2, body: { numberOfTickets: 1 },
    });
    assert.equal(res.status, 409);
  });

  it('counts tickets held by other users’ reservations against the capacity (409)', async () => {
    const event = makeEvent({ capacity: 5 });
    const url = `/users/%s/events/${event.eventID}/reservation`;
    const reserve = (id, cookie, n) =>
      api(url.replace('%s', id), { method: 'POST', cookie, body: { numberOfTickets: n } });

    assert.equal((await reserve(2, user2, 3)).status, 201); // 3 of 5 held
    const tooMany = await reserve(3, user3, 3); // 3 + 3 > 5
    assert.equal(tooMany.status, 409);
    assert.equal((await tooMany.json()).error?.code ?? 'CONFLICT', 'CONFLICT');
    assert.equal((await reserve(3, user3, 2)).status, 201); // exactly fills the capacity
    assert.equal((await reserve(4, user4, 1)).status, 409);
  });

  it('counts already sold tickets against the capacity (409)', async () => {
    const event = makeEvent({ capacity: 4, ticketsSold: 3 });
    const url = `/users/2/events/${event.eventID}/reservation`;
    assert.equal((await api(url, { method: 'POST', cookie: user2, body: { numberOfTickets: 2 } })).status, 409);
    assert.equal((await api(url, { method: 'POST', cookie: user2, body: { numberOfTickets: 1 } })).status, 201);
  });
});

describe('POST /users/:userid/events/:eventid/payment', () => {
  const pay = (userId, cookie, eventId, body) =>
    api(`/users/${userId}/events/${eventId}/payment`, { method: 'POST', cookie, body });

  it('creates a payment (201) with amount, QR code and sold tickets updated', async () => {
    const event = makeEvent({ price: 12.5, capacity: 10, ticketsSold: 1 });
    const res = await pay(2, user2, event.eventID, { numberOfTickets: 3, paymentMethod: 'CARD' });
    assert.equal(res.status, 201);
    const data = (await res.json()).data;
    assert.equal(data.userId, 2);
    assert.equal(data.eventId, event.eventID);
    assert.equal(data.numberOfTickets, 3);
    assert.equal(data.paymentMethod, 'CARD');
    assert.equal(data.amount, 37.5);
    assert.equal(data.paidAt, dateIn(0));
    assert.match(data.qrCode, /^[0-9a-f-]{36}$/);
    assert.equal(event.ticketsSold, 4);
    assert.ok(payments.some((p) => p.id === data.id));
  });

  it('computes the amount without floating point drift', async () => {
    const event = makeEvent({ price: 0.1 });
    const res = await pay(2, user2, event.eventID, { numberOfTickets: 3, paymentMethod: 'BANK_TRANSFER' });
    assert.equal((await res.json()).data.amount, 0.3);
  });

  it('gives different QR codes to different payments', async () => {
    const event = makeEvent();
    const a = (await (await pay(2, user2, event.eventID, { numberOfTickets: 1, paymentMethod: 'CARD' })).json()).data;
    const b = (await (await pay(3, user3, event.eventID, { numberOfTickets: 1, paymentMethod: 'CARD' })).json()).data;
    assert.notEqual(a.qrCode, b.qrCode);
  });

  it('consumes the user’s own reservation', async () => {
    const event = makeEvent({ capacity: 3 });
    await api(`/users/2/events/${event.eventID}/reservation`, { method: 'POST', cookie: user2, body: { numberOfTickets: 3 } });
    // The reservation holds the whole capacity, yet its owner can still pay for it.
    const res = await pay(2, user2, event.eventID, { numberOfTickets: 3, paymentMethod: 'PAYPAL' });
    assert.equal(res.status, 201);
    assert.equal(reservations.some((r) => r.userId === 2 && r.eventId === event.eventID), false);
    assert.equal(event.ticketsSold, 3);

    const mine = (await (await api('/users/2/my-events', { cookie: user2 })).json()).data;
    assert.equal(mine.find((e) => e.eventID === event.eventID).myEventStatus, 'PURCHASED');
  });

  it('rejects an invalid payment method (400)', async () => {
    const event = makeEvent();
    for (const paymentMethod of [undefined, 'CASH', 'card', 5]) {
      const res = await pay(2, user2, event.eventID, { numberOfTickets: 1, paymentMethod });
      assert.equal(res.status, 400, `paymentMethod=${paymentMethod}`);
    }
    assert.equal(payments.some((p) => p.eventId === event.eventID), false);
  });

  it('validates numberOfTickets (400)', async () => {
    const event = makeEvent();
    for (const numberOfTickets of [undefined, 0, -2, 2.5, '1']) {
      const res = await pay(2, user2, event.eventID, { numberOfTickets, paymentMethod: 'CARD' });
      assert.equal(res.status, 400, `numberOfTickets=${JSON.stringify(numberOfTickets)}`);
    }
  });

  it('rejects past events (400) and unknown or non-approved events (404)', async () => {
    const past = makeEvent({ date: dateIn(-2) });
    const pending = makeEvent({ status: 'PENDING' });
    assert.equal((await pay(2, user2, past.eventID, { numberOfTickets: 1, paymentMethod: 'CARD' })).status, 400);
    assert.equal((await pay(2, user2, pending.eventID, { numberOfTickets: 1, paymentMethod: 'CARD' })).status, 404);
    assert.equal((await pay(2, user2, 99999999, { numberOfTickets: 1, paymentMethod: 'CARD' })).status, 404);
  });

  it('rejects paying twice for the same event (409) without selling more tickets', async () => {
    const event = makeEvent();
    assert.equal((await pay(2, user2, event.eventID, { numberOfTickets: 1, paymentMethod: 'CARD' })).status, 201);
    const again = await pay(2, user2, event.eventID, { numberOfTickets: 1, paymentMethod: 'CARD' });
    assert.equal(again.status, 409);
    assert.equal(event.ticketsSold, 1);
  });

  it('respects the capacity, including tickets held by other users (409)', async () => {
    const event = makeEvent({ capacity: 4 });
    await api(`/users/3/events/${event.eventID}/reservation`, { method: 'POST', cookie: user3, body: { numberOfTickets: 3 } });
    assert.equal((await pay(2, user2, event.eventID, { numberOfTickets: 2, paymentMethod: 'CARD' })).status, 409);
    assert.equal(event.ticketsSold, 0);
    assert.equal((await pay(2, user2, event.eventID, { numberOfTickets: 1, paymentMethod: 'CARD' })).status, 201);
  });
});

describe('PUT /users/:userid/past-events/:eventid (rating)', () => {
  const rate = (userId, cookie, eventId, rating) =>
    api(`/users/${userId}/past-events/${eventId}`, { method: 'PUT', cookie, body: { rating } });

  // A past FREE event the given users are allowed to rate (for free events declared interest is
  // enough; it is added directly, since the API refuses interest in past events).
  function ratedEvent(userIds) {
    const event = makeEvent({ date: dateIn(-5), price: 0 });
    for (const userId of userIds) interests.push({ userId, eventId: event.eventID, interested: true });
    return event;
  }

  it('stores the rating and returns the event average', async () => {
    const event = ratedEvent([2]);
    const res = await rate(2, user2, event.eventID, 4);
    assert.equal(res.status, 200);
    const data = (await res.json()).data;
    assert.equal(data.userId, 2);
    assert.equal(data.eventId, event.eventID);
    assert.equal(data.rating, 4);
    assert.equal(data.ratedAt, dateIn(0));
    assert.equal(data.averageRating, 4);
    assert.equal(event.rating, 4);
  });

  it('averages ratings from several users, rounded to one decimal', async () => {
    const event = ratedEvent([2, 3, 4]);
    await rate(2, user2, event.eventID, 5);
    await rate(3, user3, event.eventID, 4);
    const res = await rate(4, user4, event.eventID, 4);
    assert.equal((await res.json()).data.averageRating, 4.3); // (5+4+4)/3 = 4.333…
  });

  it('replaces the user’s earlier rating instead of adding a second one', async () => {
    const event = ratedEvent([2, 3]);
    await rate(2, user2, event.eventID, 1);
    await rate(3, user3, event.eventID, 5);
    const res = await rate(2, user2, event.eventID, 3);
    assert.equal((await res.json()).data.averageRating, 4); // (3+5)/2
    assert.equal(ratings.filter((r) => r.eventId === event.eventID).length, 2);
  });

  it('accepts the bounds 1 and 5 and rejects everything else (400)', async () => {
    const event = ratedEvent([2]);
    assert.equal((await rate(2, user2, event.eventID, 1)).status, 200);
    assert.equal((await rate(2, user2, event.eventID, 5)).status, 200);
    for (const rating of [0, 6, -1, 3.5, '4', null, undefined]) {
      const res = await rate(2, user2, event.eventID, rating);
      assert.equal(res.status, 400, `rating=${JSON.stringify(rating)}`);
    }
    assert.equal(event.rating, 5);
  });

  it('rejects ratings for events that have not started yet (400)', async () => {
    const laterToday = makeEvent({ date: dateIn(0), time: '23:59', price: 0 });
    const future = makeEvent({ date: dateIn(10), price: 0 });
    for (const event of [laterToday, future]) {
      interests.push({ userId: 2, eventId: event.eventID, interested: true });
      const res = await rate(2, user2, event.eventID, 5);
      assert.equal(res.status, 400);
      assert.match((await res.json()).message, /past/i);
    }
    assert.equal(ratings.some((r) => r.eventId === laterToday.eventID || r.eventId === future.eventID), false);
  });

  it('requires interest or a payment to rate a free event (400)', async () => {
    const event = makeEvent({ date: dateIn(-5), price: 0 });
    assert.equal((await rate(2, user2, event.eventID, 5)).status, 400);

    // interested:false does not count
    interests.push({ userId: 2, eventId: event.eventID, interested: false });
    assert.equal((await rate(2, user2, event.eventID, 5)).status, 400);

    // Once interested, the same user can rate.
    interests.find((i) => i.eventId === event.eventID).interested = true;
    assert.equal((await rate(2, user2, event.eventID, 5)).status, 200);
  });

  it('allows rating a paid event only after payment (400 with just interest)', async () => {
    const event = makeEvent({ date: dateIn(-5) });
    interests.push({ userId: 4, eventId: event.eventID, interested: true });
    assert.equal((await rate(4, user4, event.eventID, 2)).status, 400);

    payments.push({
      id: 900002, userId: 4, eventId: event.eventID, numberOfTickets: 1,
      paymentMethod: 'CARD', amount: 10, qrCode: 'x', paidAt: dateIn(-9),
    });
    assert.equal((await rate(4, user4, event.eventID, 2)).status, 200);
  });

  it('returns 404 for unknown or non-approved events', async () => {
    const pending = makeEvent({ date: dateIn(-5), status: 'PENDING' });
    assert.equal((await rate(2, user2, 99999999, 5)).status, 404);
    assert.equal((await rate(2, user2, pending.eventID, 5)).status, 404);
  });
});

describe('GET /users/:userid/recommendations/events', () => {
  it('returns at most 5 upcoming approved events that the user has not saved', async () => {
    const saved = makeEvent();
    await api(`/users/10/events/${saved.eventID}`, { method: 'PUT', cookie: user10, body: { interest: true } });
    makeEvent({ date: dateIn(-4) });
    makeEvent({ status: 'PENDING' });
    for (let i = 0; i < 8; i += 1) makeEvent();

    const res = await api('/users/10/recommendations/events', { cookie: user10 });
    assert.equal(res.status, 200);
    const data = (await res.json()).data;
    assert.ok(data.length > 0 && data.length <= 5);
    const today = dateIn(0);
    for (const event of data) {
      assert.equal(event.status, 'APPROVED');
      assert.ok(event.date >= today, `${event.eventID} is upcoming`);
      assert.notEqual(event.eventID, saved.eventID);
    }
  });

  it('puts events of categories the user already follows first', async () => {
    const liked = makeEvent({ category: 'MUSIC' });
    // Fill the pool with other-category events so ordering matters.
    for (let i = 0; i < 6; i += 1) makeEvent({ category: otherCategory('MUSIC') });
    const preferredBefore = makeEvent({ category: 'MUSIC' });
    await api(`/users/10/events/${liked.eventID}`, { method: 'PUT', cookie: user10, body: { interest: true } });

    const data = (await (await api('/users/10/recommendations/events', { cookie: user10 })).json()).data;
    const flags = data.map((e) => e.category === 'MUSIC');
    // No preferred-category event may come after a non-preferred one.
    assert.equal(flags.join(','), [...flags].sort((a, b) => Number(b) - Number(a)).join(','));
    assert.equal(data[0].category, 'MUSIC', 'the first recommendation is in a followed category');
    assert.ok(preferredBefore.eventID > 0);
  });
});
