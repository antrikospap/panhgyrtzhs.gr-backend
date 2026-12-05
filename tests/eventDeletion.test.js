/**
 * Integration tests for the event deletion policy:
 *   - providers delete PENDING/REJECTED events directly, but APPROVED (published) events only
 *     through a deletion request that an admin approves or rejects;
 *   - admins review requests with the provider's data and the event's data/activity;
 *   - providers can only act on their own events.
 * Run with: npm test
 */
import { authDb, sessionCookieFor, sessionCookieForMockUser, startServer, apiClient } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { events } = await import('../data/events.js');
const { eventDeletionRequests } = await import('../data/eventDeletionRequests.js');
const { reservations } = await import('../data/reservations.js');

const eventById = (id) => events.find((e) => e.eventID === id);

let server;
let api;
let provider5; // owns 101, 102 (APPROVED), 107 (PENDING)
let provider7; // owns 105, 110 (APPROVED), 106 (PENDING)
let provider9; // owns 108 (REJECTED)
let admin;
let user;

before(async () => {
  server = await startServer();
  api = apiClient(server.baseUrl);
  provider5 = await sessionCookieForMockUser(5);
  provider7 = await sessionCookieForMockUser(7);
  admin = await sessionCookieForMockUser(1);
  user = await sessionCookieForMockUser(2);
  // Provider 9 is banned in the mock data; use an unbanned copy of the role for the REJECTED-event case.
  authDb.user.find((u) => u.id === '9').isBanned = false;
  provider9 = await sessionCookieForMockUser(9);
});

after(() => server.close());

describe('DELETE /providers/:providerid/events/:eventid', () => {
  it('requires a session (401) and the PROVIDER or ADMIN role (403)', async () => {
    assert.equal((await api('/providers/5/events/107', { method: 'DELETE' })).status, 401);
    assert.equal((await api('/providers/5/events/107', { method: 'DELETE', cookie: user })).status, 403);
  });

  it("forbids a provider from acting on another provider's route (403)", async () => {
    const res = await api('/providers/5/events/107', { method: 'DELETE', cookie: provider7 });
    assert.equal(res.status, 403);
    assert.ok(eventById(107));
  });

  it("hides other providers' events behind 404 even on the provider's own route", async () => {
    const res = await api('/providers/7/events/107', { method: 'DELETE', cookie: provider7 });
    assert.equal(res.status, 404);
    assert.ok(eventById(107));
  });

  it('returns 400 for non-numeric ids', async () => {
    const res = await api('/providers/5/events/abc', { method: 'DELETE', cookie: provider5 });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'VALIDATION_ERROR');
  });

  it('refuses to delete a published (APPROVED) event: 409 DELETION_REQUEST_REQUIRED', async () => {
    const res = await api('/providers/5/events/102', { method: 'DELETE', cookie: provider5 });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error, 'DELETION_REQUEST_REQUIRED');
    assert.ok(eventById(102), 'event 102 still exists');
  });

  it('lets a provider delete their own PENDING event directly', async () => {
    const res = await api('/providers/5/events/107', { method: 'DELETE', cookie: provider5 });
    assert.equal(res.status, 200);
    assert.equal(eventById(107), undefined);
  });

  it('lets a provider delete their own REJECTED event directly (when it has no sales)', async () => {
    const rejectedNoSales = { ...eventById(108), eventID: 9602, ticketsSold: 0 };
    events.push(rejectedNoSales);
    const res = await api('/providers/9/events/9602', { method: 'DELETE', cookie: provider9 });
    assert.equal(res.status, 200);
    assert.equal(eventById(9602), undefined);
  });

  it('refuses direct delete by provider when a non-approved event has sold tickets (409)', async () => {
    const soldPending = { ...eventById(106), eventID: 9601, status: 'PENDING', ticketsSold: 2 };
    events.push(soldPending);
    const res = await api('/providers/7/events/9601', { method: 'DELETE', cookie: provider7 });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error, 'DELETION_REQUEST_REQUIRED');
    assert.ok(eventById(9601), 'event with sales is not deleted');
  });
});

describe('POST /providers/:providerid/events/:eventid/deletion-requests', () => {
  const submit = (providerId, eventId, cookie, body = { reason: 'Η εκδήλωση ακυρώνεται.' }) =>
    api(`/providers/${providerId}/events/${eventId}/deletion-requests`, { method: 'POST', cookie, body });

  it('creates a PENDING request for an own APPROVED event (201)', async () => {
    const res = await submit(5, 102, provider5);
    const body = await res.json();
    assert.equal(res.status, 201);
    assert.equal(body.data.status, 'PENDING');
    assert.equal(body.data.eventId, 102);
    assert.equal(body.data.providerId, 5);
    assert.equal(body.data.reason, 'Η εκδήλωση ακυρώνεται.');
    assert.ok(eventById(102), 'the event stays published until an admin decides');
  });

  it('rejects a second request while one is pending (409 DELETION_ALREADY_REQUESTED)', async () => {
    const res = await submit(5, 102, provider5);
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error, 'DELETION_ALREADY_REQUESTED');
  });

  it('says no request is needed for a PENDING event (409 DELETION_REQUEST_NOT_NEEDED)', async () => {
    const res = await submit(7, 106, provider7);
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error, 'DELETION_REQUEST_NOT_NEEDED');
  });

  it("returns 404 for another provider's event and 403 for another provider's route", async () => {
    assert.equal((await submit(5, 105, provider5)).status, 404);
    assert.equal((await submit(7, 105, provider5)).status, 403);
  });

  it('requires a reason of at most 1000 characters (400)', async () => {
    for (const body of [{}, { reason: '   ' }, { reason: 'x'.repeat(1001) }]) {
      const res = await submit(7, 105, provider7, body);
      assert.equal(res.status, 400);
      assert.equal((await res.json()).error, 'VALIDATION_ERROR');
    }
  });

  it('lets the provider follow their own requests only', async () => {
    const res = await api('/providers/5/deletion-requests', { cookie: provider5 });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.ok(body.data.length >= 1);
    assert.ok(body.data.every((r) => r.providerId === 5));
    assert.equal(body.data[0].eventTitle, eventById(102).eventTitle);
    assert.equal((await api('/providers/7/deletion-requests', { cookie: provider5 })).status, 403);
  });
});

describe('admin review: /events/deletion-requests', () => {
  const requestFor = (eventId) => eventDeletionRequests.find((r) => r.eventId === eventId && r.status === 'PENDING');

  it('is ADMIN only (401 / 403)', async () => {
    assert.equal((await api('/events/deletion-requests')).status, 401);
    assert.equal((await api('/events/deletion-requests', { cookie: provider5 })).status, 403);
    assert.equal((await api('/events/deletion-requests/1/status', { method: 'PUT', cookie: provider7, body: { status: 'APPROVED' } })).status, 403);
  });

  it('lists requests with the provider data and the event data/activity', async () => {
    const res = await api('/events/deletion-requests?status=PENDING', { cookie: admin });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.ok(body.data.every((r) => r.status === 'PENDING'));

    const review = body.data.find((r) => r.eventId === 110);
    assert.equal(review.provider.id, 7);
    assert.equal(review.provider.organization, 'Εκπολιτιστικός Σύλλογος Πατρών');
    assert.equal(review.provider.subscription.isActive, true);
    assert.equal(review.event.eventID, 110);
    assert.equal(review.eventDeleted, false);
    assert.deepEqual(Object.keys(review.activity).sort(), [
      'interestedUsers', 'paidTickets', 'payments', 'ratings', 'reservations', 'reservedTickets', 'revenue', 'ticketsSold',
    ]);
    assert.equal(review.activity.reservations, 1);
    assert.equal(review.activity.payments, 1);
    assert.equal(review.activity.revenue, 16);
  });

  it('ignores lapsed reservations in event activity', async () => {
    const req = requestFor(110);
    const beforeRes = await api(`/events/deletion-requests/${req.id}`, { cookie: admin });
    const before = (await beforeRes.json()).data.activity;

    const lapsed = {
      id: 99001,
      userId: 3,
      eventId: 110,
      numberOfTickets: 4,
      reservedAt: new Date(Date.now() - 50 * 3600 * 1000).toISOString(),
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    };
    reservations.push(lapsed);
    try {
      const afterRes = await api(`/events/deletion-requests/${req.id}`, { cookie: admin });
      const after = (await afterRes.json()).data.activity;
      assert.equal(after.reservations, before.reservations);
      assert.equal(after.reservedTickets, before.reservedTickets);
    } finally {
      const idx = reservations.indexOf(lapsed);
      if (idx !== -1) reservations.splice(idx, 1);
    }
  });

  it('returns one request by id, 404 for unknown ids and 400 for bad filters', async () => {
    assert.equal((await api('/events/deletion-requests/1', { cookie: admin })).status, 200);
    assert.equal((await api('/events/deletion-requests/999', { cookie: admin })).status, 404);
    assert.equal((await api('/events/deletion-requests?status=DONE', { cookie: admin })).status, 400);
  });

  it('requires an adminNote to reject (400)', async () => {
    const id = requestFor(110).id;
    const res = await api(`/events/deletion-requests/${id}/status`, { method: 'PUT', cookie: admin, body: { status: 'REJECTED' } });
    assert.equal(res.status, 400);
    assert.equal(requestFor(110).status, 'PENDING');
  });

  it('rejects a request: the event is kept and the provider sees the reason', async () => {
    const id = requestFor(110).id;
    const res = await api(`/events/deletion-requests/${id}/status`, {
      method: 'PUT', cookie: admin, body: { status: 'REJECTED', adminNote: 'Υπάρχουν πληρωμένα εισιτήρια.' },
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.data.status, 'REJECTED');
    assert.equal(body.data.reviewedBy, 1);
    assert.ok(eventById(110), 'event 110 kept');

    const mine = await (await api('/providers/7/deletion-requests', { cookie: provider7 })).json();
    const outcome = mine.data.find((r) => r.id === id);
    assert.equal(outcome.status, 'REJECTED');
    assert.equal(outcome.adminNote, 'Υπάρχουν πληρωμένα εισιτήρια.');
  });

  it('approves a request: the event is deleted and a snapshot is kept', async () => {
    const id = requestFor(102).id;
    const res = await api(`/events/deletion-requests/${id}/status`, { method: 'PUT', cookie: admin, body: { status: 'APPROVED' } });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.data.status, 'APPROVED');
    assert.equal(body.data.eventDeleted, true);
    assert.equal(body.data.event.eventID, 102, 'snapshot of the deleted event');
    assert.equal(eventById(102), undefined);
  });

  it('cannot review the same request twice (409 REQUEST_ALREADY_REVIEWED)', async () => {
    const reviewed = eventDeletionRequests.find((r) => r.eventId === 102);
    const res = await api(`/events/deletion-requests/${reviewed.id}/status`, { method: 'PUT', cookie: admin, body: { status: 'REJECTED', adminNote: 'x' } });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error, 'REQUEST_ALREADY_REVIEWED');
  });

  it('lets a provider ask again after a rejection', async () => {
    const res = await api('/providers/7/events/110/deletion-requests', { method: 'POST', cookie: provider7, body: { reason: 'Νέα αιτιολογία.' } });
    assert.equal(res.status, 201);
  });

  it('lets an admin delete a published event directly and closes its pending requests', async () => {
    const pending = requestFor(110);
    const res = await api('/providers/7/events/110', { method: 'DELETE', cookie: admin });
    assert.equal(res.status, 200);
    assert.equal(eventById(110), undefined);
    assert.equal(pending.status, 'APPROVED');
    assert.equal(pending.reviewedBy, 1);
    assert.equal(pending.eventSnapshot.eventID, 110);
  });
});
