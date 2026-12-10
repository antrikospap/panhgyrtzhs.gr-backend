/**
 * Unit tests for event mass-assignment protection (services/eventsService.js):
 * clients (providers/users) may only write EventInput fields; admin-only fields require an ADMIN;
 * eventID is never writable.
 * Run with: npm test
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';

const service = await import('../services/eventsService.js');
const { events } = await import('../data/events.js');
const { todayInGreece } = await import('../utils/helpers.js');

const PROVIDER = { id: 5, role: 'PROVIDER' };
const USER = { id: 2, role: 'USER' };
const ADMIN = { id: 1, role: 'ADMIN' };

const athens = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Athens' });

function dateIn(days) {
  const todayStr = todayInGreece();
  const [y, m, d] = todayStr.split('-').map(Number);
  return athens.format(new Date(Date.UTC(y, m - 1, d + days)));
}

const validInput = () => ({
  eventTitle: 'Πανηγύρι Αγίου Νικολάου',
  date: dateIn(30),
  time: '21:00',
  imgEvent: 'https://panhgyrtzhs.gr/images/events/new.jpg',
  location: 'Πλατεία',
  region: 'Θεσσαλονίκη',
  price: 10,
  capacity: 300,
  category: 'TRADITIONAL',
  description: 'Παραδοσιακό πανηγύρι.',
});

/** Asserts that `fn` throws an AppError with the given status and code. */
function assertAppError(fn, statusCode, code) {
  assert.throws(fn, (err) => err.statusCode === statusCode && err.code === code);
}

describe('createEvent', () => {
  it('lets a provider create an event with EventInput fields; the system sets the rest', () => {
    const before = events.length;
    const event = service.createEvent(5, validInput(), PROVIDER);

    assert.equal(events.length, before + 1);
    assert.equal(event.status, 'PENDING');
    assert.equal(event.providerId, 5);
    assert.equal(event.provider, 'Δήμος Θεσσαλονίκης');
    assert.equal(event.ticketsSold, 0);
    assert.equal(event.rating, 0);
    assert.equal(event.eventID, Math.max(...events.map((e) => e.eventID)));
  });

  for (const [field, value] of [
    ['status', 'APPROVED'],
    ['providerId', 6],
    ['provider', 'Fake Organizer'],
    ['ticketsSold', 999],
    ['rating', 5],
  ]) {
    it(`rejects a provider setting admin-only "${field}" (403 FORBIDDEN_FIELD) and creates nothing`, () => {
      const before = events.length;
      assertAppError(() => service.createEvent(5, { ...validInput(), [field]: value }, PROVIDER), 403, 'FORBIDDEN_FIELD');
      assert.equal(events.length, before);
    });
  }

  it('rejects a USER or a missing actor setting admin-only fields (least privilege)', () => {
    assertAppError(() => service.createEvent(5, { ...validInput(), status: 'APPROVED' }, USER), 403, 'FORBIDDEN_FIELD');
    assertAppError(() => service.createEvent(5, { ...validInput(), status: 'APPROVED' }, undefined), 403, 'FORBIDDEN_FIELD');
  });

  it('rejects eventID for everyone, admins included (400 IMMUTABLE_FIELD)', () => {
    assertAppError(() => service.createEvent(5, { ...validInput(), eventID: 101 }, PROVIDER), 400, 'IMMUTABLE_FIELD');
    assertAppError(() => service.createEvent(5, { ...validInput(), eventID: 101 }, ADMIN), 400, 'IMMUTABLE_FIELD');
  });

  it('rejects unknown fields, including __proto__ (400 UNKNOWN_FIELD)', () => {
    assertAppError(() => service.createEvent(5, { ...validInput(), isFeatured: true }, PROVIDER), 400, 'UNKNOWN_FIELD');
    const polluted = JSON.parse('{"eventTitle":"x","__proto__":{"status":"APPROVED"}}');
    assertAppError(() => service.createEvent(5, polluted, ADMIN), 400, 'UNKNOWN_FIELD');
  });

  it('rejects a non-object body', () => {
    for (const body of [null, 'text', ['eventTitle']]) {
      assertAppError(() => service.createEvent(5, body, PROVIDER), 400, 'VALIDATION_ERROR');
    }
  });

  it('rejects creating an event for an account that is not a provider', () => {
    assertAppError(() => service.createEvent(2, validInput(), PROVIDER), 400, 'VALIDATION_ERROR');
  });

  it('lets an ADMIN set admin-only fields', () => {
    const event = service.createEvent(5, { ...validInput(), status: 'APPROVED', providerId: 6, rating: 4.5 }, ADMIN);
    assert.equal(event.status, 'APPROVED');
    assert.equal(event.providerId, 6);
    assert.equal(event.provider, 'Πολιτιστικός Σύλλογος Λάρισας');
    assert.equal(event.rating, 4.5);
  });

  it('validates admin-only values even for an ADMIN', () => {
    for (const bad of [{ status: 'PUBLISHED' }, { rating: 7 }, { ticketsSold: -1 }, { ticketsSold: 1.5 }, { providerId: 2 }, { provider: '  ' }]) {
      assertAppError(() => service.createEvent(5, { ...validInput(), ...bad }, ADMIN), 400, 'VALIDATION_ERROR');
    }
  });
});

describe('updateEvent', () => {
  const event102 = () => events.find((e) => e.eventID === 102);

  const event106 = () => events.find((e) => e.eventID === 106);
  const event108 = () => events.find((e) => e.eventID === 108);

  it('lets a provider edit a PENDING event; it stays PENDING for admin re-review', () => {
    assert.equal(event106().status, 'PENDING');
    const updated = service.updateEvent(106, { eventTitle: 'Νέος τίτλος', price: 12 }, PROVIDER);
    assert.equal(updated.eventTitle, 'Νέος τίτλος');
    assert.equal(updated.price, 12);
    assert.equal(updated.status, 'PENDING');
  });

  it('allows repeated provider edits while the event is still PENDING', () => {
    service.updateEvent(106, { capacity: 250 }, PROVIDER);
    service.updateEvent(106, { description: 'Δεύτερη αλλαγή' }, PROVIDER);
    assert.equal(event106().capacity, 250);
    assert.equal(event106().description, 'Δεύτερη αλλαγή');
    assert.equal(event106().status, 'PENDING');
  });

  for (const [label, getEvent, id] of [
    ['APPROVED', event102, 102],
    ['REJECTED', event108, 108],
  ]) {
    it(`locks an ${label} event for providers (409 EVENT_NOT_EDITABLE) and changes nothing`, () => {
      const snapshot = structuredClone(getEvent());
      assert.equal(snapshot.status, label);
      assertAppError(() => service.updateEvent(id, { eventTitle: 'Αλλαγή μετά την έγκριση' }, PROVIDER), 409, 'EVENT_NOT_EDITABLE');
      assertAppError(() => service.updateEvent(id, { price: 1 }, USER), 409, 'EVENT_NOT_EDITABLE');
      assertAppError(() => service.updateEvent(id, { price: 1 }, undefined), 409, 'EVENT_NOT_EDITABLE');
      assert.deepEqual(getEvent(), snapshot);
    });
  }

  it('lets an ADMIN edit an APPROVED or REJECTED event without changing its status', () => {
    service.updateEvent(102, { description: 'Διόρθωση από διαχειριστή' }, ADMIN);
    assert.equal(event102().description, 'Διόρθωση από διαχειριστή');
    assert.equal(event102().status, 'APPROVED');

    service.updateEvent(108, { price: 5 }, ADMIN);
    assert.equal(event108().price, 5);
    assert.equal(event108().status, 'REJECTED');
  });

  it('locks the event for providers again once an admin approves it', () => {
    service.setEventStatus(106, 'APPROVED');
    assertAppError(() => service.updateEvent(106, { eventTitle: 'Πολύ αργά' }, PROVIDER), 409, 'EVENT_NOT_EDITABLE');
    assert.equal(event106().eventTitle, 'Νέος τίτλος');
  });

  it('rejects a provider changing admin-only fields and leaves the event untouched', () => {
    const pending = () => events.find((e) => e.eventID === 107);
    const snapshot = structuredClone(pending());
    assert.equal(snapshot.status, 'PENDING');
    for (const field of [{ status: 'APPROVED' }, { providerId: 6 }, { rating: 5 }, { ticketsSold: 0 }, { provider: 'X' }]) {
      assertAppError(() => service.updateEvent(107, { eventTitle: 'hacked', ...field }, PROVIDER), 403, 'FORBIDDEN_FIELD');
    }
    assert.deepEqual(pending(), snapshot);
  });

  it('never lets anyone change eventID', () => {
    assertAppError(() => service.updateEvent(102, { eventID: 555 }, ADMIN), 400, 'IMMUTABLE_FIELD');
    assert.ok(event102(), 'event 102 still exists under its id');
  });

  it('lets an ADMIN change admin-only fields without resetting the status', () => {
    const updated = service.updateEvent(102, { status: 'APPROVED', providerId: 7, ticketsSold: 50 }, ADMIN);
    assert.equal(updated.status, 'APPROVED');
    assert.equal(updated.providerId, 7);
    assert.equal(updated.provider, 'Εκπολιτιστικός Σύλλογος Πατρών');
    assert.equal(updated.ticketsSold, 50);

    service.updateEvent(102, { description: 'Admin edit' }, ADMIN);
    assert.equal(event102().status, 'APPROVED');
  });

  it('returns 404 for a missing event', () => {
    assertAppError(() => service.updateEvent(99999, { eventTitle: 'x' }, ADMIN), 404, 'NOT_FOUND');
  });

  it('refuses (409 EVENT_HAS_SALES) moving an APPROVED event with sold tickets to REJECTED or PENDING', () => {
    const sold = service.createEvent(5, { ...validInput(), status: 'APPROVED', ticketsSold: 5 }, ADMIN);
    assertAppError(() => service.setEventStatus(sold.eventID, 'REJECTED'), 409, 'EVENT_HAS_SALES');
    assertAppError(() => service.updateEvent(sold.eventID, { status: 'REJECTED' }, ADMIN), 409, 'EVENT_HAS_SALES');
    assertAppError(() => service.updateEvent(sold.eventID, { status: 'PENDING' }, ADMIN), 409, 'EVENT_HAS_SALES');
    assert.equal(sold.status, 'APPROVED');
  });

  it('refuses (400 VALIDATION_ERROR) creating or updating a non-APPROVED event with ticketsSold > 0', () => {
    assertAppError(() => service.createEvent(5, { ...validInput(), status: 'PENDING', ticketsSold: 3 }, ADMIN), 400, 'VALIDATION_ERROR');
    assertAppError(() => service.createEvent(5, { ...validInput(), status: 'REJECTED', ticketsSold: 1 }, ADMIN), 400, 'VALIDATION_ERROR');
    const pending = service.createEvent(5, validInput(), PROVIDER);
    assertAppError(() => service.updateEvent(pending.eventID, { ticketsSold: 2 }, ADMIN), 400, 'VALIDATION_ERROR');
    assertAppError(() => service.updateEvent(108, { ticketsSold: 2 }, ADMIN), 400, 'VALIDATION_ERROR');
  });
});

describe('getRecommendedEvents & getBestEvents', () => {
  it('getRecommendedEvents excludes same-day started events and sold-out events', () => {
    const todayStr = todayInGreece();
    const startedToday = service.createEvent(
      5,
      { ...validInput(), date: todayStr, time: '00:00', status: 'APPROVED' },
      ADMIN,
    );
    const soldOut = service.createEvent(
      5,
      { ...validInput(), date: dateIn(60), capacity: 10, ticketsSold: 10, status: 'APPROVED' },
      ADMIN,
    );
    const available = service.createEvent(
      5,
      { ...validInput(), date: dateIn(61), capacity: 10, ticketsSold: 5, status: 'APPROVED' },
      ADMIN,
    );

    const ids = service.getRecommendedEvents(events.length).map((e) => e.eventID);
    assert.ok(!ids.includes(startedToday.eventID), 'started today excluded');
    assert.ok(!ids.includes(soldOut.eventID), 'sold-out excluded');
    assert.ok(ids.includes(available.eventID), 'future available included');
  });

  it('getBestEvents excludes unrated events and upcoming same-day events', () => {
    const todayStr = todayInGreece();
    const [y, m, d] = todayStr.split('-').map(Number);
    const yesterdayStr = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);

    const unrated = service.createEvent(
      5,
      { ...validInput(), date: yesterdayStr, time: '12:00', status: 'APPROVED', rating: 0 },
      ADMIN,
    );
    const laterToday = service.createEvent(
      5,
      { ...validInput(), date: todayStr, time: '23:59', status: 'APPROVED', rating: 5 },
      ADMIN,
    );
    const ratedPast = service.createEvent(
      5,
      { ...validInput(), date: yesterdayStr, time: '12:00', status: 'APPROVED', rating: 4.8 },
      ADMIN,
    );

    const ids = service.getBestEvents(events.length).map((e) => e.eventID);
    assert.ok(!ids.includes(unrated.eventID), 'unrated excluded');
    assert.ok(!ids.includes(laterToday.eventID), 'upcoming today excluded');
    assert.ok(ids.includes(ratedPast.eventID), 'rated past event within week included');
  });
});

describe('past start time check for non-admins', () => {
  it('refuses a provider creating or updating an event to an earlier time today (400 VALIDATION_ERROR)', () => {
    const todayStr = todayInGreece();
    assertAppError(() => service.createEvent(5, { ...validInput(), date: todayStr, time: '00:00' }, PROVIDER), 400, 'VALIDATION_ERROR');

    const pending = service.createEvent(5, { ...validInput(), date: dateIn(90), time: '20:00' }, PROVIDER);
    assertAppError(() => service.updateEvent(pending.eventID, { date: todayStr, time: '00:00' }, PROVIDER), 400, 'VALIDATION_ERROR');

    const byAdmin = service.createEvent(5, { ...validInput(), date: todayStr, time: '00:00' }, ADMIN);
    assert.equal(byAdmin.date, todayStr);
  });
});
