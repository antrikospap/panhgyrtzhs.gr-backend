/**
 * Unit and integration tests for middleware/errorHandler.js.
 * Covers AppError defaults, Better Auth 4xx/5xx APIErrors, malformed/oversized JSON bodies,
 * ValidationError, and the generic 500 INTERNAL_ERROR fallback.
 * Run with: npm test
 */
import { startServer } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { APIError } from 'better-auth/api';
import { AppError, errorHandler } from '../middleware/errorHandler.js';

function mockRes() {
  const res = { statusCode: null, body: null };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload) => {
    res.body = payload;
    return res;
  };
  return res;
}

describe('errorHandler middleware (unit)', () => {
  it('handles AppError with default and custom status/code', () => {
    const resDefault = mockRes();
    errorHandler(new AppError('boom'), {}, resDefault, () => {});
    assert.equal(resDefault.statusCode, 500);
    assert.deepEqual(resDefault.body, {
      success: false,
      data: null,
      error: 'INTERNAL_ERROR',
      message: 'boom',
    });

    const resCustom = mockRes();
    errorHandler(new AppError('Missing event.', 404, 'NOT_FOUND'), {}, resCustom, () => {});
    assert.equal(resCustom.statusCode, 404);
    assert.deepEqual(resCustom.body, {
      success: false,
      data: null,
      error: 'NOT_FOUND',
      message: 'Missing event.',
    });
  });

  it('handles Better Auth 4xx APIError with body and without body (fallback)', () => {
    const resWithBody = mockRes();
    errorHandler(
      new APIError('BAD_REQUEST', { code: 'SOME_CODE', message: 'Bad input.' }),
      {},
      resWithBody,
      () => {},
    );
    assert.equal(resWithBody.statusCode, 400);
    assert.deepEqual(resWithBody.body, {
      success: false,
      data: null,
      error: 'SOME_CODE',
      message: 'Bad input.',
    });

    const resFallback = mockRes();
    errorHandler(new APIError('BAD_REQUEST'), {}, resFallback, () => {});
    assert.equal(resFallback.statusCode, 400);
    assert.deepEqual(resFallback.body, {
      success: false,
      data: null,
      error: 'BAD_REQUEST',
      message: '',
    });
  });

  it('masks Better Auth 5xx APIError behind 500 INTERNAL_ERROR and logs it', (t) => {
    const logged = [];
    t.mock.method(console, 'error', (err) => logged.push(err));
    const apiErr = new APIError('INTERNAL_SERVER_ERROR', { message: 'db down' });
    const res = mockRes();

    errorHandler(apiErr, {}, res, () => {});

    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.body, {
      success: false,
      data: null,
      error: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred.',
    });
    assert.equal(logged.length, 1);
    assert.equal(logged[0], apiErr);
  });

  it('returns 400 INVALID_JSON for entity.parse.failed', () => {
    const err = Object.assign(new SyntaxError('Unexpected token'), { type: 'entity.parse.failed' });
    const res = mockRes();

    errorHandler(err, {}, res, () => {});

    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, {
      success: false,
      data: null,
      error: 'INVALID_JSON',
      message: 'The request body is not valid JSON.',
    });
  });

  it('returns 413 PAYLOAD_TOO_LARGE for entity.too.large', () => {
    const err = Object.assign(new Error('request entity too large'), { type: 'entity.too.large' });
    const res = mockRes();

    errorHandler(err, {}, res, () => {});

    assert.equal(res.statusCode, 413);
    assert.deepEqual(res.body, {
      success: false,
      data: null,
      error: 'PAYLOAD_TOO_LARGE',
      message: 'The request body is too large.',
    });
  });

  it('returns 400 VALIDATION_ERROR for ValidationError', () => {
    const err = new Error('Field x is invalid.');
    err.name = 'ValidationError';
    const res = mockRes();

    errorHandler(err, {}, res, () => {});

    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, {
      success: false,
      data: null,
      error: 'VALIDATION_ERROR',
      message: 'Field x is invalid.',
    });
  });

  it('masks unexpected generic errors behind 500 INTERNAL_ERROR and logs them', (t) => {
    const logged = [];
    t.mock.method(console, 'error', (err) => logged.push(err));
    const unexpected = new Error('secret stack info');
    const res = mockRes();

    errorHandler(unexpected, {}, res, () => {});

    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.body, {
      success: false,
      data: null,
      error: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred.',
    });
    assert.equal(logged.length, 1);
    assert.equal(logged[0], unexpected);
  });
});

describe('errorHandler over HTTP (413 PAYLOAD_TOO_LARGE)', () => {
  let server;

  before(async () => {
    server = await startServer();
  });

  after(() => server.close());

  it('responds 413 PAYLOAD_TOO_LARGE when JSON body exceeds 1mb', async () => {
    const res = await fetch(`${server.baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'a@example.gr', password: 'x'.repeat(1_100_000) }),
    });
    assert.equal(res.status, 413);
    assert.deepEqual(await res.json(), {
      success: false,
      data: null,
      error: 'PAYLOAD_TOO_LARGE',
      message: 'The request body is too large.',
    });
  });
});
