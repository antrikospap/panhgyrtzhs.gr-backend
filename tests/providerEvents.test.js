/**
 * Integration tests for provider event creation and editing:
 *   - POST /providers/:providerid/events stores a PENDING event only when every EventInput field is valid;
 *   - PUT /providers/:providerid/events/:eventid checks every field it receives and never blanks one out.
 * Run with: npm test
 */
import { sessionCookieForMockUser, startServer, apiClient } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { events } = await import('../data/events.js');
const { todayInGreece } = await import('../utils/helpers.js');

const athens = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Athens' });

function dateIn(days) {
  const todayStr = todayInGreece();
  const [y, m, d] = todayStr.split('-').map(Number);
  return athens.format(new Date(Date.UTC(y, m - 1, d + days)));
}

const validEvent = () => ({
  eventTitle: 'Γιορτή Τσίπουρου',
  date: dateIn(30),
  time: '20:30',
  imgEvent: 'https://panhgyrtzhs.gr/images/events/tsipouro.jpg',
  location: 'Λευκός Πύργος',
  region: 'Θεσσαλονίκη',
  price: 7.5,
  capacity: 250,
  category: 'FOOD',
  description: 'Τσίπουρο και μεζέδες.',
});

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

describe('POST /providers/:providerid/events', () => {
  it('creates a PENDING event owned by the provider (201) that the admin sees in /events/pending', async () => {
    const res = await api('/providers/5/events', { method: 'POST', cookie: provider5, body: validEvent() });
    assert.equal(res.status, 201);
    const { data } = await res.json();
    assert.equal(data.status, 'PENDING');
    assert.equal(data.providerId, 5);
    assert.equal(data.provider, 'Δήμος Θεσσαλονίκης');
    assert.equal(data.ticketsSold, 0);
    assert.equal(data.rating, 0);

    const pending = await (await api('/events/pending', { cookie: admin })).json();
    assert.ok(pending.data.some((e) => e.eventID === data.eventID));
  });

  it('rejects an empty body and lists the missing fields (400), storing nothing', async () => {
    const before = events.length;
    const res = await api('/providers/5/events', { method: 'POST', cookie: provider5, body: {} });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, 'VALIDATION_ERROR');
    assert.match(body.message, /eventTitle/);
    assert.equal(events.length, before);
  });

  it('rejects each invalid value with 400 VALIDATION_ERROR', async () => {
    const before = events.length;
    const bad = [
      { eventTitle: '   ' },
      { date: 'not-a-date' },
      { date: '2027-02-30' },
      { date: '2020-01-01' },
      { time: '25:00' },
      { time: '9pm' },
      { imgEvent: 'not-a-link' },
      { imgEvent: 'ftp://example.com/a.jpg' },
      { location: '' },
      { region: 42 },
      { price: -5 },
      { price: '10' },
      { capacity: 0 },
      { capacity: 1.5 },
      { category: 'XYZ' },
      { description: 123 },
    ];
    for (const change of bad) {
      const res = await api('/providers/5/events', { method: 'POST', cookie: provider5, body: { ...validEvent(), ...change } });
      assert.equal(res.status, 400, `${JSON.stringify(change)} is rejected`);
      assert.equal((await res.json()).error, 'VALIDATION_ERROR');
    }
    assert.equal(events.length, before);
  });

  it('rejects unknown fields (400) and system fields a provider may not set (403)', async () => {
    const unknown = await api('/providers/5/events', { method: 'POST', cookie: provider5, body: { ...validEvent(), featured: true } });
    assert.equal(unknown.status, 400);
    assert.equal((await unknown.json()).error, 'UNKNOWN_FIELD');

    const status = await api('/providers/5/events', { method: 'POST', cookie: provider5, body: { ...validEvent(), status: 'APPROVED' } });
    assert.equal(status.status, 403);
    assert.equal((await status.json()).error, 'FORBIDDEN_FIELD');
  });

  it('is closed to guests (401), plain users (403) and other providers (403)', async () => {
    assert.equal((await api('/providers/5/events', { method: 'POST', body: validEvent() })).status, 401);
    assert.equal((await api('/providers/5/events', { method: 'POST', cookie: user, body: validEvent() })).status, 403);
    assert.equal((await api('/providers/5/events', { method: 'POST', cookie: provider7, body: validEvent() })).status, 403);
  });
});

describe('PUT /providers/:providerid/events/:eventid', () => {
  let eventId;

  before(async () => {
    const res = await api('/providers/5/events', { method: 'POST', cookie: provider5, body: validEvent() });
    eventId = (await res.json()).data.eventID;
  });

  it('updates a field of an own PENDING event (200)', async () => {
    const res = await api(`/providers/5/events/${eventId}`, { method: 'PUT', cookie: provider5, body: { price: 9, time: '21:00' } });
    assert.equal(res.status, 200);
    const event = events.find((e) => e.eventID === eventId);
    assert.equal(event.price, 9);
    assert.equal(event.time, '21:00');
  });

  it('rejects invalid values and never blanks out a field (400)', async () => {
    for (const change of [{ date: 'tomorrow' }, { capacity: -10 }, { eventTitle: null }, { eventTitle: '' }, { category: 'PARTY' }]) {
      const res = await api(`/providers/5/events/${eventId}`, { method: 'PUT', cookie: provider5, body: change });
      assert.equal(res.status, 400, `${JSON.stringify(change)} is rejected`);
    }
    assert.equal(events.find((e) => e.eventID === eventId).eventTitle, 'Γιορτή Τσίπουρου');
  });

  it('does not let an admin lower the capacity below the tickets already sold (400)', async () => {
    const event101 = events.find((e) => e.eventID === 101);
    const res = await api('/providers/5/events/101', { method: 'PUT', cookie: admin, body: { capacity: event101.ticketsSold - 1 } });
    assert.equal(res.status, 400);
  });
});

describe('GET /providers/:providerid/events', () => {
  it("lists every one of the provider's own events, in every status, soonest first (200)", async () => {
    const created = (await (await api('/providers/5/events', { method: 'POST', cookie: provider5, body: validEvent() })).json()).data;

    const res = await api('/providers/5/events', { cookie: provider5 });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store', 'private data is never cached');
    const { data } = await res.json();
    const own = events.filter((e) => e.providerId === 5);
    assert.equal(data.length, own.length, 'nothing is missing');
    assert.ok(data.every((e) => e.providerId === 5), "no other provider's event");
    assert.ok(data.some((e) => e.eventID === created.eventID && e.status === 'PENDING'), 'unpublished events are included');
    const dates = data.map((e) => e.date);
    assert.deepEqual(dates, [...dates].sort(), 'sorted by date');
  });

  it("lets an admin read a provider's events (200)", async () => {
    const res = await api('/providers/5/events', { cookie: admin });
    assert.equal(res.status, 200);
  });

  it("refuses another provider, a user and a guest (403, 403, 401)", async () => {
    assert.equal((await api('/providers/5/events', { cookie: provider7 })).status, 403);
    assert.equal((await api('/providers/5/events', { cookie: user })).status, 403);
    assert.equal((await api('/providers/5/events')).status, 401);
  });

  it('rejects an invalid provider id (400)', async () => {
    assert.equal((await api('/providers/abc/events', { cookie: admin })).status, 400);
  });
});

describe('provider paths: method gate (405) and body allowlists', () => {
  const cases = [
    ['PATCH', '/providers/5/events', 'GET, HEAD, POST'],
    ['GET', '/providers/5/events/107', 'PUT, DELETE'],
    ['GET', '/providers/5/events/101/deletion-requests', 'POST'],
    ['POST', '/providers/5/deletion-requests', 'GET, HEAD'],
    ['DELETE', '/providers/5/subscription', 'GET, HEAD, POST, PUT'],
  ];
  for (const [method, path, allow] of cases) {
    it(`${method} ${path} -> 405 with Allow: ${allow}`, async () => {
      const res = await api(path, { method, cookie: provider5 });
      assert.equal(res.status, 405);
      assert.equal(res.headers.get('allow'), allow);
    });
  }

  it('runs the gate before the 405: a guest gets 401 and another provider 403', async () => {
    assert.equal((await api('/providers/5/subscription', { method: 'DELETE' })).status, 401);
    assert.equal((await api('/providers/5/subscription', { method: 'DELETE', cookie: provider7 })).status, 403);
  });

  it('refuses unknown fields in a deletion request (400) and creates no request', async () => {
    const { eventDeletionRequests } = await import('../data/eventDeletionRequests.js');
    const before = eventDeletionRequests.length;
    const res = await api('/providers/5/events/102/deletion-requests', {
      method: 'POST', cookie: provider5, body: { reason: 'Ακύρωση.', status: 'APPROVED' },
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'VALIDATION_ERROR');
    assert.equal(eventDeletionRequests.length, before);
  });

  it('refuses unknown fields in the admin review bodies (400)', async () => {
    const status = await api('/events/107/status', { method: 'PUT', cookie: admin, body: { status: 'REJECTED', providerId: 6 } });
    assert.equal(status.status, 400);
    const review = await api('/events/deletion-requests/1/status', {
      method: 'PUT', cookie: admin, body: { status: 'REJECTED', adminNote: 'Όχι.', reviewedBy: 99 },
    });
    assert.equal(review.status, 400);
  });
});
