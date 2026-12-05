/**
 * Ids are never reused, and deleting an event cleans up what depends on it:
 *   - createIdSequence (utils/ids.js) only goes up, also after the newest row is deleted, and skips
 *     ids added directly to the collection;
 *   - a new event never gets the id of a deleted one (so old records can't attach to it);
 *   - deleting an event (provider, admin, approved deletion request) releases its reservations and
 *     interests and keeps its payments and ratings.
 * Run with: npm test
 */
import { sessionCookieForMockUser, startServer, apiClient } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { createIdSequence } = await import('../utils/ids.js');
const { events } = await import('../data/events.js');
const { reservations } = await import('../data/reservations.js');
const { interests } = await import('../data/interests.js');
const { payments } = await import('../data/payments.js');
const { ratings } = await import('../data/ratings.js');
const eventsService = await import('../services/eventsService.js');

const validEvent = () => ({
  eventTitle: 'Γιορτή Κάστανου',
  date: '2099-10-05',
  time: '19:00',
  imgEvent: 'https://panhgyrtzhs.gr/images/events/kastano.jpg',
  location: 'Πλατεία',
  region: 'Θεσσαλονίκη',
  price: 5,
  capacity: 100,
  category: 'FOOD',
});

describe('createIdSequence', () => {
  it('starts after the highest existing id and counts up', () => {
    const rows = [{ id: 3 }, { id: 7 }];
    const next = createIdSequence(rows);
    assert.equal(next(), 8);
    assert.equal(next(), 9);
  });

  it('never reuses an id after the newest row is deleted', () => {
    const rows = [{ id: 1 }, { id: 2 }];
    const next = createIdSequence(rows);
    rows.push({ id: next() }); // 3
    rows.pop(); // delete the newest
    assert.equal(next(), 4);
  });

  it('skips ids that were added to the collection directly', () => {
    const rows = [{ id: 1 }];
    const next = createIdSequence(rows);
    rows.push({ id: 50 });
    assert.equal(next(), 51);
  });

  it('works on an empty collection and with another id field', () => {
    const rows = [];
    const next = createIdSequence(rows, 'eventID');
    assert.equal(next(), 1);
    rows.push({ eventID: 10 });
    assert.equal(next(), 11);
  });
});

describe('event ids over HTTP', () => {
  let server;
  let api;
  let provider5;

  before(async () => {
    server = await startServer();
    api = apiClient(server.baseUrl);
    provider5 = await sessionCookieForMockUser(5);
  });

  after(() => server.close());

  it('gives a new event a higher id than the newest one that was deleted', async () => {
    const create = async () => {
      const res = await api('/providers/5/events', { method: 'POST', cookie: provider5, body: validEvent() });
      assert.equal(res.status, 201);
      return (await res.json()).data.eventID;
    };
    const first = await create();
    assert.equal(first, Math.max(...events.map((e) => e.eventID)), 'it is the newest event');

    const del = await api(`/providers/5/events/${first}`, { method: 'DELETE', cookie: provider5 });
    assert.equal(del.status, 200);
    assert.ok(!events.some((e) => e.eventID === first));

    const second = await create();
    assert.ok(second > first, `new id ${second} > deleted id ${first}`);
  });
});

describe('deleteEvent cascade', () => {
  /** Creates an APPROVED event (as an admin) with one row of each linked record. */
  function eventWithActivity() {
    const event = eventsService.createEvent(5, { ...validEvent(), status: 'APPROVED' }, { id: 1, role: 'ADMIN' });
    const eventId = event.eventID;
    reservations.push({ id: 90000 + eventId, userId: 3, eventId, numberOfTickets: 2, reservedAt: '2099-01-01' });
    interests.push({ userId: 4, eventId, interested: true });
    payments.push({ id: 90000 + eventId, userId: 2, eventId, numberOfTickets: 1, paymentMethod: 'CARD', amount: 5, qrCode: `QR-${eventId}`, paidAt: '2099-01-01' });
    ratings.push({ userId: 2, eventId, rating: 5, ratedAt: '2099-01-02' });
    return eventId;
  }

  function assertCascade(eventId) {
    assert.ok(!events.some((e) => e.eventID === eventId), 'the event is gone');
    assert.ok(!reservations.some((r) => r.eventId === eventId), 'its reservations are released');
    assert.ok(!interests.some((i) => i.eventId === eventId), 'its interests are removed');
    assert.ok(payments.some((p) => p.eventId === eventId), 'its payments are kept');
    assert.ok(ratings.some((r) => r.eventId === eventId), 'its ratings are kept');
  }

  it('applies to a direct delete', () => {
    const eventId = eventWithActivity();
    eventsService.deleteEvent(eventId);
    assertCascade(eventId);
  });

  it('applies to an admin deleting through the provider route', async () => {
    const { deleteProviderEvent } = await import('../services/eventDeletionService.js');
    const eventId = eventWithActivity();
    deleteProviderEvent(5, eventId, { id: 1, role: 'ADMIN' });
    assertCascade(eventId);
  });

  it('applies to an approved deletion request', async () => {
    const { requestEventDeletion, reviewDeletionRequest } = await import('../services/eventDeletionService.js');
    const eventId = eventWithActivity();
    const request = requestEventDeletion(5, eventId, 'Ακύρωση λόγω καιρού.');
    const reviewed = reviewDeletionRequest(request.id, { status: 'APPROVED' }, { id: 1 });
    assert.equal(reviewed.eventDeleted, true);
    assert.equal(reviewed.eventSnapshot.eventID, eventId, 'the snapshot is kept');
    assertCascade(eventId);
  });

  it("does not touch another event's records", () => {
    const keep = eventWithActivity();
    const remove = eventWithActivity();
    eventsService.deleteEvent(remove);
    assert.ok(reservations.some((r) => r.eventId === keep));
    assert.ok(interests.some((i) => i.eventId === keep));
  });
});
