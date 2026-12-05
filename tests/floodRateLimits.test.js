/**
 * Tests for the per-IP flood limiters (middleware/security.js): the event images and the API have
 * separate counters, and each answers 429 once its own limit is used up.
 * The limits are set very low here, before the app loads. Tests in this file share the counters
 * (one client IP), so they run in order.
 * Run with: npm test
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.RATE_LIMIT_MAX = '3';
process.env.IMAGE_RATE_LIMIT_MAX = '5';

const { startServer } = await import('./helpers.js');

let server;
const get = (path) => fetch(`${server.baseUrl}${path}`);

const LIMITED = {
  success: false,
  data: null,
  error: 'TOO_MANY_REQUESTS',
  message: 'Too many requests, please try again later.',
};

before(async () => {
  server = await startServer();
});

after(() => server.close());

describe('flood rate limits', () => {
  it('limits event images with their own counter, missing files included', async () => {
    for (let i = 0; i < 4; i++) {
      const res = await get('/images/events/101.jpg');
      assert.equal(res.status, 200);
      await res.arrayBuffer();
    }
    const missing = await get('/images/events/does-not-exist.jpg');
    assert.equal(missing.status, 404);
    await missing.text();

    const limited = await get('/images/events/101.jpg');
    assert.equal(limited.status, 429);
    assert.deepEqual(await limited.json(), LIMITED);
  });

  it('keeps the whole API budget after the images are used up', async () => {
    for (let i = 0; i < 3; i++) {
      const res = await get('/best-events');
      assert.equal(res.status, 200);
      await res.text();
    }
    const limited = await get('/best-events');
    assert.equal(limited.status, 429);
    assert.deepEqual(await limited.json(), LIMITED);
  });
});
