/**
 * Unit tests for defensive guards and error catch paths in middleware/auth.js.
 * Run with: npm test
 */
import './helpers.js';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { auth as betterAuth } from '../config/auth.js';
import {
  optionalAuth,
  requireAuth,
  requireRole,
  requireSelf,
  requireSelfOrAdmin,
} from '../middleware/auth.js';

describe('middleware/auth defensive guards', () => {
  it('requireAuth forwards errors thrown while reading the session', async (t) => {
    const boom = new Error('session store down');
    t.mock.method(betterAuth.api, 'getSession', async () => {
      throw boom;
    });

    let forwarded;
    await requireAuth({ headers: {} }, { set() {} }, (err) => {
      forwarded = err;
    });
    assert.equal(forwarded, boom);
  });

  it('optionalAuth treats a thrown session error as a guest and continues', async (t) => {
    t.mock.method(betterAuth.api, 'getSession', async () => {
      throw new Error('session store down');
    });

    const req = { headers: {} };
    let nextArg = 'unset';
    await optionalAuth(req, { vary() {} }, (err) => {
      nextArg = err;
    });
    assert.equal(nextArg, undefined);
    assert.equal(req.user, undefined);
  });

  it('requireSelfOrAdmin, requireSelf, and requireRole return 401 UNAUTHORIZED when req.user is missing', () => {
    for (const mw of [
      requireSelfOrAdmin('providerid'),
      requireSelf(),
      requireRole('ADMIN'),
    ]) {
      let forwarded;
      mw({ params: {} }, {}, (err) => {
        forwarded = err;
      });
      assert.equal(forwarded.statusCode, 401);
      assert.equal(forwarded.code, 'UNAUTHORIZED');
    }
  });

  it('requireRole throws when called with no roles', () => {
    assert.throws(() => requireRole(), /needs at least one role/);
  });
});
