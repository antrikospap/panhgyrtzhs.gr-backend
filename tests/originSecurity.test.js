/**
 * Tests for cross-origin security: CORS restricted to the trusted origins, the CSRF origin check on
 * state-changing requests, TRUSTED_ORIGINS validation and the TRUST_PROXY setting.
 * The test helper trusts FRONTEND_ORIGIN (http://localhost:5173); the API's own origin is
 * http://localhost:3000 (BETTER_AUTH_URL default).
 * Run with: npm test
 */
import { FRONTEND_ORIGIN, TEST_PASSWORD, sessionCookieForMockUser, setMockUserPassword, startServer, authDb } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const { resolveTrustProxy } = await import('../config/proxy.js');

const EVIL_ORIGIN = 'https://evil.example';
const API_ORIGIN = 'http://localhost:3000';

let server;

/** fetch with explicit headers (Node's fetch sends no Origin unless told to). */
const send = (path, { method = 'GET', headers = {}, body } = {}) =>
  fetch(`${server.baseUrl}${path}`, {
    method,
    redirect: 'manual',
    headers: { ...(body && { 'Content-Type': 'application/json' }), ...headers },
    body: body && JSON.stringify(body),
  });

const login = (headers) =>
  send('/login', { method: 'POST', headers, body: { email: 'giannis.k@gmail.com', password: TEST_PASSWORD } });

before(async () => {
  server = await startServer();
  await setMockUserPassword(2); // giannis_k logs in with TEST_PASSWORD (never a real mock password)
});

after(() => server.close());

describe('CORS', () => {
  it('lets the trusted frontend read responses with credentials', async () => {
    const res = await send('/best-events', { headers: { Origin: FRONTEND_ORIGIN } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), FRONTEND_ORIGIN);
    assert.equal(res.headers.get('access-control-allow-credentials'), 'true');
    assert.match(res.headers.get('vary') ?? '', /Origin/);
  });

  it('gives any other origin no CORS headers, so its pages cannot read responses', async () => {
    const res = await send('/best-events', { headers: { Origin: EVIL_ORIGIN } });
    assert.equal(res.status, 200, 'the request itself is harmless (GET never changes state)');
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    assert.equal(res.headers.get('access-control-allow-credentials'), null);
  });

  it('answers the preflight of a protected PUT/DELETE for the frontend (preflights carry no cookies)', async () => {
    for (const method of ['PUT', 'DELETE']) {
      const res = await send('/users/giannis_k', {
        method: 'OPTIONS',
        headers: { Origin: FRONTEND_ORIGIN, 'Access-Control-Request-Method': method, 'Access-Control-Request-Headers': 'content-type' },
      });
      assert.equal(res.status, 204, method);
      assert.equal(res.headers.get('access-control-allow-origin'), FRONTEND_ORIGIN);
      assert.match(res.headers.get('access-control-allow-methods'), new RegExp(method));
      assert.match(res.headers.get('access-control-allow-headers'), /Content-Type/i);
    }
  });

  it('refuses the preflight of any other origin (no CORS headers: the browser blocks the request)', async () => {
    const res = await send('/users/giannis_k', {
      method: 'OPTIONS',
      headers: { Origin: EVIL_ORIGIN, 'Access-Control-Request-Method': 'DELETE' },
    });
    assert.equal(res.headers.get('access-control-allow-origin'), null);
  });

  it('still sends a plain OPTIONS (not a preflight) to the authentication gate', async () => {
    assert.equal((await send('/users/giannis_k', { method: 'OPTIONS' })).status, 401);
  });

  it("trusts the API's own origin (e.g. Swagger UI at /api-docs)", async () => {
    const res = await send('/best-events', { headers: { Origin: API_ORIGIN } });
    assert.equal(res.headers.get('access-control-allow-origin'), API_ORIGIN);
  });
});

describe('origin check (CSRF)', () => {
  it('refuses a state-changing request from another origin, even without a cookie', async () => {
    const res = await login({ Origin: EVIL_ORIGIN });
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), {
      success: false,
      data: null,
      error: 'INVALID_ORIGIN',
      message: 'Requests from this origin are not allowed.',
    });
  });

  it('refuses the "null" origin (sandboxed or privacy-stripped pages)', async () => {
    assert.equal((await login({ Origin: 'null' })).status, 403);
  });

  it('accepts the trusted frontend and the API itself', async () => {
    assert.equal((await login({ Origin: FRONTEND_ORIGIN })).status, 303);
    assert.equal((await login({ Origin: API_ORIGIN })).status, 303);
  });

  it('accepts non-browser clients (no Origin), unless Referer or Fetch Metadata shows a cross-site page', async () => {
    assert.equal((await login({})).status, 303, 'curl/server/tests');
    assert.equal((await login({ Referer: `${FRONTEND_ORIGIN}/login` })).status, 303);
    assert.equal((await login({ Referer: `${EVIL_ORIGIN}/attack.html` })).status, 403);
    assert.equal((await login({ 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    assert.equal((await login({ 'Sec-Fetch-Site': 'same-site' })).status, 403);
  });

  it("does not let another origin use the victim's cookie to change the account", async () => {
    const cookie = await sessionCookieForMockUser(3);
    const sessionsBefore = authDb.session.filter((s) => s.userId === '3').length;
    await sessionCookieForMockUser(3); // a second device

    const res = await send('/users/eleni_p/sessions', { method: 'DELETE', headers: { Cookie: cookie, Origin: EVIL_ORIGIN } });
    assert.equal(res.status, 403);
    assert.equal(authDb.session.filter((s) => s.userId === '3').length, sessionsBefore + 1, 'no session was revoked');

    const fromFrontend = await send('/users/eleni_p/sessions', { method: 'DELETE', headers: { Cookie: cookie, Origin: FRONTEND_ORIGIN } });
    assert.equal(fromFrontend.status, 200, 'the same request from the frontend works');
  });

  it('never checks GET/HEAD (they must not change state)', async () => {
    assert.equal((await send('/best-events', { headers: { Origin: EVIL_ORIGIN } })).status, 200);
    assert.equal((await send('/best-events', { method: 'HEAD', headers: { Origin: EVIL_ORIGIN } })).status, 200);
  });
});

describe('TRUSTED_ORIGINS validation (config/origins.js)', () => {
  const projectRoot = fileURLToPath(new URL('..', import.meta.url));
  const originsUrl = new URL('../config/origins.js', import.meta.url).href;

  /** Loads config/origins.js in a fresh process and returns its exit status, stdout and stderr. */
  function loadOrigins(env) {
    const code = `const { trustedOrigins } = await import(${JSON.stringify(originsUrl)}); console.log(JSON.stringify(trustedOrigins));`;
    return spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: projectRoot,
      env: { ...process.env, ...env },
      encoding: 'utf-8',
    });
  }

  it('normalizes valid origins and removes duplicates', () => {
    const result = loadOrigins({
      NODE_ENV: 'production',
      TRUSTED_ORIGINS: ' https://Panhgyrtzhs.onrender.com/ , https://panhgyrtzhs.onrender.com,https://www.panhgyrtzhs.gr:443',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), ['https://panhgyrtzhs.onrender.com', 'https://www.panhgyrtzhs.gr']);
  });

  for (const [label, value, nodeEnv, message] of [
    ['a wildcard', 'https://*.onrender.com', 'development', /wildcards are not allowed/],
    ['a path', 'https://panhgyrtzhs.onrender.com/app', 'development', /without a path/],
    ['an invalid URL', 'not a url', 'development', /invalid URL/],
    ['another scheme', 'ftp://panhgyrtzhs.gr', 'development', /must use http:\/\/ or https:\/\//],
    ['http:// in production', 'http://panhgyrtzhs.onrender.com', 'production', /must use https:\/\/ in production/],
  ]) {
    it(`refuses to start with ${label}`, () => {
      const result = loadOrigins({ NODE_ENV: nodeEnv, TRUSTED_ORIGINS: value });
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, message);
    });
  }
});

describe('TRUST_PROXY (config/proxy.js)', () => {
  /** Runs resolveTrustProxy with temporary environment values. */
  function resolveWith(env) {
    const saved = { NODE_ENV: process.env.NODE_ENV, TRUST_PROXY: process.env.TRUST_PROXY };
    try {
      for (const [key, value] of Object.entries(env)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      return resolveTrustProxy();
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }

  it('is required in production (a forgotten value would put every user behind one IP)', () => {
    assert.throws(() => resolveWith({ NODE_ENV: 'production', TRUST_PROXY: undefined }), /TRUST_PROXY must be set in production/);
  });

  it('refuses "true", which would let clients spoof their IP and bypass rate limits', () => {
    assert.throws(() => resolveWith({ NODE_ENV: 'production', TRUST_PROXY: 'true' }), /lets attackers bypass rate limiting/);
  });

  it('accepts a hop count, Express address lists and an explicit "no proxy"', () => {
    assert.equal(resolveWith({ NODE_ENV: 'production', TRUST_PROXY: '1' }), 1);
    assert.equal(resolveWith({ NODE_ENV: 'production', TRUST_PROXY: 'loopback, 10.0.0.0/8' }), 'loopback, 10.0.0.0/8');
    assert.equal(resolveWith({ NODE_ENV: 'production', TRUST_PROXY: 'false' }), false);
    assert.equal(resolveWith({ NODE_ENV: 'development', TRUST_PROXY: undefined }), false, 'optional outside production');
  });
});
