/**
 * Reservations are temporary seat holds (ReservationRules, services/userEventsService.js):
 *   - at most MAX_TICKETS_PER_USER (10) tickets per user per event, for a reservation or a payment;
 *   - an unpaid reservation lapses 48 h after it is made, or when the event starts if sooner; a lapsed
 *     one holds no seats, is not RESERVED in my-events, can be replaced and is purged;
 *   - deleting an account releases its reservations (seats back on sale) and keeps its payments.
 * Run with: npm test
 */
import { TEST_PASSWORD, sessionCookieForMockUser, startServer, apiClient } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { events } = await import('../data/events.js');
const { interests } = await import('../data/interests.js');
const { reservations } = await import('../data/reservations.js');
const { payments } = await import('../data/payments.js');
const { ReservationRules } = await import('../config/constants.js');
const { eventStartsAt } = await import('../utils/helpers.js');
const service = await import('../services/userEventsService.js');

const HOUR = 60 * 60 * 1000;
const athens = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** An APPROVED event starting `hoursFromNow` hours from now (Greek local date and time). */
let nextTestEventId = 9700;
function eventStartingIn(hoursFromNow, capacity = 100) {
  const [date, time] = athens.format(new Date(Date.now() + hoursFromNow * HOUR)).split(' ');
  const event = {
    eventID: nextTestEventId++, eventTitle: 'Test', providerId: 5, provider: 'Δήμος Θεσσαλονίκης', description: '',
    date, time, imgEvent: 'https://panhgyrtzhs.gr/images/events/test.jpg', location: 'Test', region: 'Θεσσαλονίκη',
    price: 10, capacity, ticketsSold: 0, rating: 0, category: 'MUSIC', status: 'APPROVED',
  };
  events.push(event);
  return event;
}

/** A reservation row that lapsed a minute ago. */
const lapsed = (userId, eventId, numberOfTickets) => ({
  id: 98000 + reservations.length, userId, eventId, numberOfTickets,
  reservedAt: new Date(Date.now() - 49 * HOUR).toISOString(), expiresAt: new Date(Date.now() - 60_000).toISOString(),
});

describe('eventStartsAt (Greek local time -> instant)', () => {
  it('uses UTC+3 in summer and UTC+2 in winter', () => {
    assert.equal(eventStartsAt('2026-07-15', '20:30').toISOString(), '2026-07-15T17:30:00.000Z');
    assert.equal(eventStartsAt('2026-12-20', '20:00').toISOString(), '2026-12-20T18:00:00.000Z');
  });
});

describe('ticket cap (service)', () => {
  it(`refuses more than ${ReservationRules.MAX_TICKETS_PER_USER} tickets for a reservation or a payment`, () => {
    const event = eventStartingIn(24 * 30);
    for (const call of [
      () => service.reserveEvent(2, event.eventID, ReservationRules.MAX_TICKETS_PER_USER + 1),
      () => service.prepayForEvent(2, event.eventID, ReservationRules.MAX_TICKETS_PER_USER + 1, 'CARD'),
    ]) {
      assert.throws(call, (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR');
    }
    assert.ok(!reservations.some((r) => r.eventId === event.eventID));
  });

  it('accepts exactly the cap', () => {
    const event = eventStartingIn(24 * 30);
    const reservation = service.reserveEvent(2, event.eventID, ReservationRules.MAX_TICKETS_PER_USER);
    assert.equal(reservation.numberOfTickets, ReservationRules.MAX_TICKETS_PER_USER);
  });
});

describe('reservation expiry', () => {
  it('expires 48 h after it is made when the event is later than that', () => {
    const event = eventStartingIn(24 * 30);
    const before = Date.now();
    const reservation = service.reserveEvent(3, event.eventID, 1);
    const ttl = Date.parse(reservation.expiresAt) - Date.parse(reservation.reservedAt);
    assert.equal(ttl, ReservationRules.RESERVATION_TTL_MS);
    assert.ok(Date.parse(reservation.reservedAt) >= before);
  });

  it('expires when the event starts when that is sooner than 48 h', () => {
    const event = eventStartingIn(10);
    const reservation = service.reserveEvent(3, event.eventID, 1);
    assert.equal(reservation.expiresAt, eventStartsAt(event.date, event.time).toISOString());
  });

  it('a lapsed reservation frees its seats; an active one keeps them', () => {
    const event = eventStartingIn(24 * 30, 5);
    reservations.push(lapsed(4, event.eventID, 5));
    // All 5 seats were held by a lapsed reservation: they are free again.
    const mine = service.reserveEvent(2, event.eventID, 5);
    assert.equal(mine.numberOfTickets, 5);
    // Now an active reservation holds them: nobody else gets a seat.
    assert.throws(() => service.reserveEvent(3, event.eventID, 1), (error) => error.statusCode === 409);
  });

  it('a lapsed reservation is not RESERVED in my-events and can be replaced by a new one', () => {
    const event = eventStartingIn(24 * 30);
    reservations.push(lapsed(10, event.eventID, 2));
    assert.ok(!service.getMyEvents(10).some((e) => e.eventID === event.eventID));
    assert.throws(() => service.addMyEvent(10, event.eventID, 'RESERVED'), (error) => error.statusCode === 400);

    const fresh = service.reserveEvent(10, event.eventID, 3);
    const rows = reservations.filter((r) => r.userId === 10 && r.eventId === event.eventID);
    assert.deepEqual(rows, [fresh], 'the lapsed row was replaced, not kept beside the new one');
    assert.equal(service.getMyEvents(10).find((e) => e.eventID === event.eventID)?.myEventStatus, 'RESERVED');
  });

  it('paying after the reservation lapsed counts the seats fresh and removes the lapsed row', () => {
    const event = eventStartingIn(24 * 30, 3);
    reservations.push(lapsed(4, event.eventID, 3)); // the user's own lapsed hold
    const payment = service.prepayForEvent(4, event.eventID, 3, 'CARD');
    assert.equal(payment.numberOfTickets, 3);
    assert.equal(event.ticketsSold, 3);
    assert.ok(!reservations.some((r) => r.userId === 4 && r.eventId === event.eventID));
  });

  it('an unpaid reservation does not let the user rate the event afterwards', () => {
    const event = eventStartingIn(24 * 30);
    reservations.push(lapsed(2, event.eventID, 1));
    event.date = '2000-01-01'; // the event is now in the past
    assert.throws(() => service.ratePastEvent(2, event.eventID, 5), (error) => error.statusCode === 400);
  });

  it('requires payment to rate a paid event (interest alone is only enough for free events)', () => {
    const paid = eventStartingIn(24 * 30);
    paid.price = 25;
    paid.date = '2000-01-01';
    interests.push({ userId: 2, eventId: paid.eventID, interested: true });
    assert.throws(
      () => service.ratePastEvent(2, paid.eventID, 1),
      (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR',
    );
    assert.equal(paid.rating, 0);

    const free = eventStartingIn(24 * 30);
    free.price = 0;
    free.date = '2000-01-01';
    interests.push({ userId: 2, eventId: free.eventID, interested: true });
    const rated = service.ratePastEvent(2, free.eventID, 5);
    assert.equal(rated.averageRating, 5);
  });

  it('refuses reservations and payments for an event that already started earlier today', () => {
    const [todayDate] = athens.format(new Date()).split(' ');
    const startedEarlier = eventStartingIn(-1);
    startedEarlier.date = todayDate;
    startedEarlier.time = '00:00';
    for (const call of [
      () => service.reserveEvent(2, startedEarlier.eventID, 1),
      () => service.prepayForEvent(2, startedEarlier.eventID, 1, 'CARD'),
      () => service.declareInterest(2, startedEarlier.eventID, true),
    ]) {
      assert.throws(call, (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR');
    }
  });

  it('reserving a free event also records interest so it stays in my-events and can be rated after lapsing', () => {
    const free = eventStartingIn(24 * 30);
    free.price = 0;
    const reservation = service.reserveEvent(2, free.eventID, 2);

    assert.ok(interests.some((entry) => entry.userId === 2 && entry.eventId === free.eventID && entry.interested));

    reservation.expiresAt = new Date(Date.now() - 60_000).toISOString();
    const mine = service.getMyEvents(2).find((e) => e.eventID === free.eventID);
    assert.equal(mine?.myEventStatus, 'INTERESTED');

    free.date = '2000-01-01';
    const rated = service.ratePastEvent(2, free.eventID, 5);
    assert.equal(rated.averageRating, 5);
  });

  it('allows rating an event that already started earlier today while still rejecting future events', () => {
    const [todayDate] = athens.format(new Date()).split(' ');
    const startedToday = eventStartingIn(-1);
    startedToday.price = 0;
    startedToday.date = todayDate;
    startedToday.time = '00:00';
    interests.push({ userId: 2, eventId: startedToday.eventID, interested: true });
    const rated = service.ratePastEvent(2, startedToday.eventID, 4);
    assert.equal(rated.averageRating, 4);

    const upcoming = eventStartingIn(24);
    upcoming.price = 0;
    interests.push({ userId: 2, eventId: upcoming.eventID, interested: true });
    assert.throws(
      () => service.ratePastEvent(2, upcoming.eventID, 4),
      (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR',
    );
  });
});

describe('purgeExpiredReservations', () => {
  it('deletes only lapsed reservations', () => {
    const event = eventStartingIn(24 * 30);
    const active = service.reserveEvent(3, event.eventID, 1);
    const old = lapsed(4, event.eventID, 1);
    reservations.push(old);

    assert.ok(service.purgeExpiredReservations() >= 1);
    assert.ok(reservations.includes(active), 'the active one is kept');
    assert.ok(!reservations.includes(old), 'the lapsed one is gone');
    assert.ok(reservations.every((r) => service.isActiveReservation(r)), 'no lapsed row is left');
  });
});

describe('account deletion releases the reservations', () => {
  let server;
  let api;
  let sofia;

  before(async () => {
    server = await startServer();
    api = apiClient(server.baseUrl);
    sofia = await sessionCookieForMockUser(10); // sofia_m, a USER
  });

  after(() => server.close());

  it('gives the seats back and keeps the payments (DELETE /users/{username})', async () => {
    const event = eventStartingIn(24 * 30, 4);
    const reserve = await api(`/users/10/events/${event.eventID}/reservation`, {
      method: 'POST', cookie: sofia, body: { numberOfTickets: 4 },
    });
    assert.equal(reserve.status, 201);
    assert.throws(() => service.reserveEvent(2, event.eventID, 1), (error) => error.statusCode === 409, 'sold out while held');
    const paymentsBefore = payments.filter((p) => p.userId === 10).length;

    const del = await api('/users/sofia_m', { method: 'DELETE', cookie: sofia, body: { current_password: TEST_PASSWORD } });
    assert.equal(del.status, 200);

    assert.ok(!reservations.some((r) => r.userId === 10), "the deleted account's reservations are released");
    assert.equal(service.reserveEvent(2, event.eventID, 4).numberOfTickets, 4, 'the seats are on sale again');
    assert.equal(payments.filter((p) => p.userId === 10).length, paymentsBefore, 'payments are kept');
  });
});

describe('service-level validation guards', () => {
  it('rejects invalid inputs when called directly', () => {
    const upcoming = eventStartingIn(24 * 30);
    const past = eventStartingIn(-24);
    past.price = 0;
    interests.push({ userId: 2, eventId: past.eventID, interested: true });

    for (const call of [
      () => service.reserveEvent(2, upcoming.eventID, 0),
      () => service.declareInterest(2, upcoming.eventID, 'yes'),
      () => service.addMyEvent(2, upcoming.eventID, 'GOING'),
      () => service.prepayForEvent(2, upcoming.eventID, 1, 'CASH'),
      () => service.ratePastEvent(2, past.eventID, 6),
    ]) {
      assert.throws(call, (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR');
    }
  });
});
