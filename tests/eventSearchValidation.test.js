/**
 * Tests for L1: input validation on events.
 *   - non-numeric event ids are 400 (not 404);
 *   - maxPrice must be a non-negative amount (never silently ignored);
 *   - impossible calendar dates are rejected;
 *   - category must be one of EventCategory.
 * Run with: npm test
 */
import { sessionCookieForMockUser, startServer, apiClient } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { isValidDateString, isNonNegativeAmountString } = await import('../utils/validators.js');
const { EventCategory } = await import('../config/constants.js');
const { events } = await import('../data/events.js');

let server;
let api;

/** GET /events with the given query parameters (values are URL-encoded). */
const search = (params) => api(`/events?${new URLSearchParams(params)}`);
/** Raw query string, for repeated parameters. */
const searchRaw = (query) => api(`/events?${query}`);

async function assertValidationError(res, messagePattern) {
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.equal(body.error, 'VALIDATION_ERROR');
  assert.equal(body.data, null);
  if (messagePattern) assert.match(body.message, messagePattern);
}

before(async () => {
  server = await startServer();
  api = apiClient(server.baseUrl);
});

after(() => server.close());

describe('isValidDateString', () => {
  it('accepts real calendar dates, including leap days', () => {
    for (const d of ['2026-07-15', '2024-02-29', '2000-02-29', '2026-12-31', '2026-01-01']) {
      assert.equal(isValidDateString(d), true, d);
    }
  });

  it('rejects impossible dates instead of rolling them over', () => {
    for (const d of ['2026-02-31', '2026-02-29', '1900-02-29', '2026-04-31', '2026-13-01', '2026-00-10', '2026-01-00', '2026-01-32']) {
      assert.equal(isValidDateString(d), false, d);
    }
  });

  it('rejects other formats and non-strings', () => {
    for (const d of ['2026-7-15', '15-07-2026', '2026/07/15', '2026-07-15T00:00:00Z', ' 2026-07-15', '', null, 20260715, ['2026-07-15']]) {
      assert.equal(isValidDateString(d), false, String(d));
    }
  });
});

describe('isNonNegativeAmountString', () => {
  it('accepts non-negative amounts with up to 2 decimals', () => {
    for (const v of ['0', '15', '12.5', '12.50', '9999999.99']) assert.equal(isNonNegativeAmountString(v), true, v);
  });

  it('rejects everything else', () => {
    for (const v of ['abc', '-5', '1e3', '12.345', '12.', '.5', ' 5', '5 ', '', 'Infinity', 'NaN', '0x10', 15, ['5']]) {
      assert.equal(isNonNegativeAmountString(v), false, String(v));
    }
  });
});

describe('GET /events validation', () => {
  const valid = { location: 'Θεσσαλονίκη', date: '2027-07-15' };

  it('still finds events with valid filters', async () => {
    const res = await search({ ...valid, category: 'MUSIC', maxPrice: '25' });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.deepEqual(body.data.map((e) => e.eventID), [101]);
  });

  it('applies maxPrice as a real filter (decimals accepted)', async () => {
    assert.equal((await (await search({ ...valid, maxPrice: '24.99' })).json()).data.length, 0, '101 costs 25');
    assert.equal((await (await search({ ...valid, maxPrice: '25.00' })).json()).data.length, 1);
    assert.equal((await (await search({ ...valid, maxPrice: '0' })).json()).data.length, 0);
  });

  it('rejects a non-numeric or negative maxPrice instead of ignoring it (400)', async () => {
    for (const maxPrice of ['abc', '-5', '1e3', '12.345', 'Infinity']) {
      await assertValidationError(await search({ ...valid, maxPrice }), /maxPrice/);
    }
  });

  it('rejects impossible dates (400) and keeps valid ones', async () => {
    for (const date of ['2026-02-31', '2025-02-29', '2026-13-01', '2026-00-10', '15-07-2026']) {
      await assertValidationError(await search({ ...valid, date }), /calendar date/);
    }
    assert.equal((await search({ ...valid, date: '2024-02-29' })).status, 200);
  });

  it(`rejects a category outside ${Object.values(EventCategory).join('/')} (400)`, async () => {
    for (const category of ['ROCK', 'music', '', ' MUSIC']) {
      const res = await search({ ...valid, category });
      if (category === '') {
        assert.equal(res.status, 200, 'an empty optional filter means "no filter"');
        continue;
      }
      await assertValidationError(res, /Category must be one of MUSIC, FOOD, TRADITIONAL, CULTURAL, OTHER/);
    }
    for (const category of Object.values(EventCategory)) {
      assert.equal((await search({ ...valid, category })).status, 200, category);
    }
  });

  it('rejects repeated parameters (arrays) instead of misreading them (400)', async () => {
    await assertValidationError(await searchRaw('location=a&date=2026-07-15&category=MUSIC&category=FOOD'));
    await assertValidationError(await searchRaw('location=a&date=2026-07-15&maxPrice=5&maxPrice=10'));
    await assertValidationError(await searchRaw('location=a&location=b&date=2026-07-15'));
    await assertValidationError(await searchRaw('location=a&date[$gt]=2026-01-01'));
  });

  it('requires location and bounds its length (date is optional)', async () => {
    await assertValidationError(await search({ date: '2026-07-15' }), /Location is required/);
    await assertValidationError(await search({ location: '   ', date: '2026-07-15' }), /Location is required/);
    await assertValidationError(await search({ location: 'x'.repeat(101), date: '2026-07-15' }), /at most 100/);
    assert.equal((await search({ location: 'Θεσσαλονίκη' })).status, 200);
  });

  it('rejects unknown query parameters on GET /events and GET /best-events (400)', async () => {
    await assertValidationError(await search({ ...valid, foo: 'bar' }), /Unknown field/);
    await assertValidationError(await api('/best-events?period=month'), /period/);
    await assertValidationError(await api('/best-events?extra=1'), /Unknown field/);
  });

  it('searches future APPROVED events by location when date is omitted or empty', async () => {
    const base = {
      providerId: 5,
      provider: 'Δήμος Θεσσαλονίκης',
      description: '',
      time: '20:00',
      imgEvent: 'https://panhgyrtzhs.gr/images/events/test.jpg',
      location: 'Αρετσού',
      region: 'Καλαμαριά-Test',
      price: 15,
      capacity: 100,
      ticketsSold: 0,
      rating: 0,
      category: 'MUSIC',
    };
    events.push(
      { ...base, eventID: 9501, eventTitle: 'Past', date: '2000-01-01', status: 'APPROVED' },
      { ...base, eventID: 9502, eventTitle: 'Pending', date: '2099-05-01', status: 'PENDING' },
      { ...base, eventID: 9503, eventTitle: 'Rejected', date: '2099-05-02', status: 'REJECTED' },
      { ...base, eventID: 9504, eventTitle: 'Future Later', date: '2099-08-10', status: 'APPROVED', price: 30, category: 'FOOD' },
      { ...base, eventID: 9505, eventTitle: 'Future Sooner', date: '2099-06-01', status: 'APPROVED', price: 10, category: 'MUSIC' },
    );

    const noDate = await (await search({ location: 'Καλαμαριά-Test' })).json();
    assert.deepEqual(noDate.data.map((e) => e.eventID), [9505, 9504]);

    const emptyDate = await (await search({ location: 'Καλαμαριά-Test', date: '' })).json();
    assert.deepEqual(emptyDate.data.map((e) => e.eventID), [9505, 9504]);

    const filtered = await (await search({ location: 'Καλαμαριά-Test', category: 'MUSIC', maxPrice: '15' })).json();
    assert.deepEqual(filtered.data.map((e) => e.eventID), [9505]);
  });

  it('trims the location before searching', async () => {
    const body = await (await search({ location: '  Θεσσαλονίκη  ', date: '2027-07-15' })).json();
    assert.deepEqual(body.data.map((e) => e.eventID), [101]);
  });
});

describe('event id validation', () => {
  it('GET /events/:eventid returns 400 for non-numeric ids and 404 for unknown numeric ids', async () => {
    for (const id of ['abc', '0', '-1', '1.5', '101abc']) {
      await assertValidationError(await api(`/events/${id}`), /eventid/);
    }
    assert.equal((await api('/events/99999')).status, 404);
  });

  it('PUT /events/:eventid/status (admin) validates the id too (400 instead of 404)', async () => {
    const admin = await sessionCookieForMockUser(1);
    const res = await api('/events/abc/status', { method: 'PUT', cookie: admin, body: { status: 'APPROVED' } });
    await assertValidationError(res, /eventid/);
    const unknown = await api('/events/99999/status', { method: 'PUT', cookie: admin, body: { status: 'APPROVED' } });
    assert.equal(unknown.status, 404);
  });

  it('still checks authorization before validation on the admin route', async () => {
    assert.equal((await api('/events/abc/status', { method: 'PUT', body: { status: 'APPROVED' } })).status, 401);
  });
});
