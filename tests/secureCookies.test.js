/**
 * Tests for H2: in production the server refuses to start without an https:// BETTER_AUTH_URL,
 * and the session cookie is always marked Secure.
 * Each case runs config/auth.js in a fresh Node process with its own environment, because the
 * shared test helper forces NODE_ENV=test.
 * Run with: npm test
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const configUrl = new URL('../config/auth.js', import.meta.url).href;
const storeUrl = new URL('../data/authStore.js', import.meta.url).href;
const passwordUrl = new URL('../utils/password.js', import.meta.url).href;
const SECRET = randomBytes(32).toString('base64');

/** Runs `code` as an ES module in a fresh process with the given environment overrides. */
function runWith(env, code) {
  const childEnv = { ...process.env, BETTER_AUTH_SECRET: SECRET, ...env };
  for (const [key, value] of Object.entries(env)) if (value === undefined) delete childEnv[key];
  return spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: projectRoot, env: childEnv, encoding: 'utf-8' });
}

const loadConfig = (env) => runWith(env, `await import(${JSON.stringify(configUrl)});`);

/** Signs a fresh account in and prints its Set-Cookie header (no HTTP server needed). */
const SIGN_IN_AND_PRINT_COOKIE = `
  const { auth } = await import(${JSON.stringify(configUrl)});
  const { authDb } = await import(${JSON.stringify(storeUrl)});
  const { hashPassword } = await import(${JSON.stringify(passwordUrl)});
  const now = new Date();
  authDb.user.push({ id: '777', name: 'cookie_test', email: 'cookie.test@example.gr', emailVerified: true, image: null,
    username: 'cookie_test', displayUsername: 'cookie_test', role: 'USER', isBanned: false, createdAt: now, updatedAt: now });
  authDb.account.push({ id: 'acc-777', userId: '777', accountId: '777', providerId: 'credential',
    password: await hashPassword('Cookie-Test-1'), createdAt: now, updatedAt: now });
  const res = await auth.api.signInEmail({ body: { email: 'cookie.test@example.gr', password: 'Cookie-Test-1' }, asResponse: true });
  process.stdout.write(res.headers.getSetCookie().join('\\n'));
`;

describe('BETTER_AUTH_URL check (config/auth.js)', () => {
  const refuses = [
    ['missing in production', { NODE_ENV: 'production', BETTER_AUTH_URL: undefined }, /BETTER_AUTH_URL must be set in production/],
    ['http:// in production', { NODE_ENV: 'production', BETTER_AUTH_URL: 'http://api.panhgyrtzhs.gr' }, /must use https:\/\/ in production/],
    ['http://localhost in production', { NODE_ENV: 'production', BETTER_AUTH_URL: 'http://localhost:3000' }, /must use https:\/\/ in production/],
    ['malformed (any environment)', { NODE_ENV: 'development', BETTER_AUTH_URL: 'not a url' }, /not a valid URL/],
    ['non-http scheme (any environment)', { NODE_ENV: 'development', BETTER_AUTH_URL: 'ftp://api.panhgyrtzhs.gr' }, /must use http:\/\/ or https:\/\//],
  ];

  for (const [label, env, expected] of refuses) {
    it(`refuses to start when the URL is ${label}`, () => {
      const result = loadConfig(env);
      assert.notEqual(result.status, 0, 'process exited with an error');
      assert.match(result.stderr, expected);
    });
  }

  it('starts in production with an https:// URL', () => {
    const result = loadConfig({ NODE_ENV: 'production', BETTER_AUTH_URL: 'https://api.panhgyrtzhs.gr' });
    assert.equal(result.status, 0, result.stderr);
  });

  it('still starts in development with http://localhost or no URL at all', () => {
    assert.equal(loadConfig({ NODE_ENV: 'development', BETTER_AUTH_URL: 'http://localhost:3000' }).status, 0);
    assert.equal(loadConfig({ NODE_ENV: 'development', BETTER_AUTH_URL: undefined }).status, 0);
  });
});

describe('session cookie Secure flag', () => {
  it('is Secure (and __Secure- prefixed, HttpOnly, SameSite=Lax) in production', () => {
    const result = runWith({ NODE_ENV: 'production', BETTER_AUTH_URL: 'https://api.panhgyrtzhs.gr' }, SIGN_IN_AND_PRINT_COOKIE);
    assert.equal(result.status, 0, result.stderr);
    const cookie = result.stdout;
    assert.match(cookie, /^__Secure-better-auth\.session_token=/);
    assert.match(cookie, /;\s*Secure/i);
    assert.match(cookie, /;\s*HttpOnly/i);
    assert.match(cookie, /;\s*SameSite=Lax/i);
  });

  it('is not Secure in local development over http://localhost (so login works without TLS)', () => {
    const result = runWith({ NODE_ENV: 'development', BETTER_AUTH_URL: 'http://localhost:3000' }, SIGN_IN_AND_PRINT_COOKIE);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^better-auth\.session_token=/);
    assert.doesNotMatch(result.stdout, /;\s*Secure/i);
  });
});
