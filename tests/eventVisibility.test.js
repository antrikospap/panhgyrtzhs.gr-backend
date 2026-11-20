/**
 * Tests for event visibility (H3): GET /events/:eventid shows APPROVED events to everyone, but
 * PENDING/REJECTED events only to the owning provider and admins (everyone else gets 404).
 * Run with: npm test
 */
import { sessionCookieForMockUser, startServer, apiClient } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

let server;
let api;
let ownerOf107; // provider 5 owns 107 (PENDING)
let ownerOf108; // provider 9 owns 108 (REJECTED)
let otherProvider; // provider 7
let user;
let admin;

before(async () => {
  server = await startServer();
  api = apiClient(server.baseUrl);
  ownerOf107 = await sessionCookieForMockUser(5);
  otherProvider = await sessionCookieForMockUser(7);
  user = await sessionCookieForMockUser(2);
  admin = await sessionCookieForMockUser(1);
  const { authDb } = await import('./helpers.js');
  authDb.user.find((u) => u.id === '9').isBanned = false; // provider 9 is banned in the mock data
  ownerOf108 = await sessionCookieForMockUser(9);
});

after(() => server.close());

const NOT_FOUND = (id) => ({ success: false, data: null, error: 'NOT_FOUND', message: `Event ${id} not found.` });

describe('GET /events/:eventid', () => {
  it('shows APPROVED events to guests (cacheable, varies by cookie)', async () => {
    const res = await api('/events/101');
    assert.equal(res.status, 200);
    assert.equal((await res.json()).data.status, 'APPROVED');
    assert.equal(res.headers.get('cache-control'), null);
    assert.match(res.headers.get('vary') ?? '', /Cookie/i);
  });

  for (const [id, status] of [[107, 'PENDING'], [108, 'REJECTED']]) {
    it(`hides a ${status} event from guests, users and other providers (404, same as missing)`, async () => {
      for (const cookie of [undefined, user, otherProvider]) {
        const res = await api(`/events/${id}`, { cookie });
        assert.equal(res.status, 404);
        assert.deepEqual(await res.json(), NOT_FOUND(id));
      }
      const missing = await api('/events/99999');
      assert.equal(missing.status, 404, 'indistinguishable from a non-existent event');
    });
  }

  it('shows a PENDING event to its own provider (not cached)', async () => {
    const res = await api('/events/107', { cookie: ownerOf107 });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).data.status, 'PENDING');
    assert.equal(res.headers.get('cache-control'), 'no-store');
  });

  it('shows a REJECTED event to its own provider', async () => {
    const res = await api('/events/108', { cookie: ownerOf108 });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).data.status, 'REJECTED');
  });

  it('shows unpublished events to admins', async () => {
    for (const id of [107, 108]) {
      const res = await api(`/events/${id}`, { cookie: admin });
      assert.equal(res.status, 200, `event ${id}`);
    }
  });

  it('treats forged session cookies as guests (no error, no unpublished data)', async () => {
    const res = await api('/events/107', { cookie: 'better-auth.session_token=forged.value' });
    assert.equal(res.status, 404);
    assert.equal((await api('/events/101', { cookie: 'better-auth.session_token=forged.value' })).status, 200);
  });

  it('returns 400 for non-numeric ids', async () => {
    const res = await api('/events/abc');
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'VALIDATION_ERROR');
  });
});

describe('listings stay APPROVED-only', () => {
  it('never lists unpublished events publicly', async () => {
    for (const path of ['/best-events', '/recommendations/events', '/events?location=Θεσσαλονίκη&date=2026-12-05']) {
      const res = await api(encodeURI(path));
      const body = await res.json();
      assert.equal(res.status, 200, path);
      assert.ok(body.data.every((e) => e.status === 'APPROVED'), path);
    }
  });
});
