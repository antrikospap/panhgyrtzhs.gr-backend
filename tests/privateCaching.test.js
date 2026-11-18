/**
 * Tests for M2: every response of a protected (requireAuth) route is marked Cache-Control: no-store,
 * success and rejection alike; public routes are left cacheable.
 * Run with: npm test
 */
import { sessionCookieForMockUser, startServer, apiClient } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

let server;
let api;
let admin;
let provider5;
let user2;

before(async () => {
  server = await startServer();
  api = apiClient(server.baseUrl);
  admin = await sessionCookieForMockUser(1);
  provider5 = await sessionCookieForMockUser(5);
  user2 = await sessionCookieForMockUser(2);
});

after(() => server.close());

describe('Cache-Control on protected routes', () => {
  const protectedOk = () => [
    ['admin: deletion requests (provider contact details)', '/events/deletion-requests', admin],
    ['admin: one deletion request', '/events/deletion-requests/1', admin],
    ['admin: pending events', '/events/pending', admin],
    ['admin: landing page', '/admin', admin],
    ['provider: landing page', '/providers/5', provider5],
    ["provider: own deletion requests", '/providers/5/deletion-requests', provider5],
    ['user: own page', '/users/giannis_k', user2],
  ];

  it('marks every successful private response no-store', async () => {
    for (const [label, path, cookie] of protectedOk()) {
      const res = await api(path, { cookie });
      assert.equal(res.status, 200, label);
      assert.equal(res.headers.get('cache-control'), 'no-store', label);
    }
  });

  it('marks rejections of protected routes no-store too (401, 403, 405)', async () => {
    const cases = [
      ['401 no session', '/events/deletion-requests', undefined, 401],
      ['403 wrong role', '/events/deletion-requests', user2, 403],
      ['403 other account', '/users/eleni_p', user2, 403],
    ];
    for (const [label, path, cookie, status] of cases) {
      const res = await api(path, { cookie });
      assert.equal(res.status, status, label);
      assert.equal(res.headers.get('cache-control'), 'no-store', label);
    }
    const notAllowed = await api('/users/giannis_k', { method: 'POST', cookie: user2 });
    assert.equal(notAllowed.status, 405);
    assert.equal(notAllowed.headers.get('cache-control'), 'no-store');
  });

  it('leaves public routes cacheable', async () => {
    for (const path of ['/best-events', '/recommendations/events', '/events/101']) {
      const res = await api(path);
      assert.equal(res.status, 200, path);
      assert.equal(res.headers.get('cache-control'), null, path);
    }
  });
});
