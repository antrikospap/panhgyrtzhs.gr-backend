/**
 * FRONTEND_URL is required outside tests: every email link opens a frontend page, so a server without
 * it would send links nobody can use. config/auth.js refuses to start instead. Each case loads the
 * module in a child process with an explicit environment (no .env file is read: only server.js loads dotenv).
 * Run with: npm test
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const authModule = new URL('../config/auth.js', import.meta.url).href;
const backendRoot = fileURLToPath(new URL('..', import.meta.url));

/** Loads config/auth.js with the given environment; returns { ok, output }. */
function loadAuthConfig(env) {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(authModule)});`], {
    cwd: backendRoot,
    env: {
      PATH: process.env.PATH,
      SYSTEMROOT: process.env.SYSTEMROOT, // needed by Node on Windows
      BETTER_AUTH_SECRET: 'x'.repeat(40),
      EMAIL_TRANSPORT: 'memory',
      ...env,
    },
    encoding: 'utf8',
  });
  return { ok: result.status === 0, output: `${result.stdout}${result.stderr}` };
}

describe('FRONTEND_URL at startup', () => {
  it('refuses to start without FRONTEND_URL in development', () => {
    const { ok, output } = loadAuthConfig({ NODE_ENV: 'development' });
    assert.equal(ok, false);
    assert.match(output, /FRONTEND_URL is not set/);
  });

  it('refuses to start without FRONTEND_URL when NODE_ENV is unset', () => {
    const { ok, output } = loadAuthConfig({});
    assert.equal(ok, false);
    assert.match(output, /FRONTEND_URL is not set/);
  });

  it('starts with FRONTEND_URL set', () => {
    const { ok, output } = loadAuthConfig({ NODE_ENV: 'development', FRONTEND_URL: 'http://localhost:5173' });
    assert.equal(ok, true, output);
  });

  it('starts without it under NODE_ENV=test (the links default to http://localhost:5173)', () => {
    const { ok, output } = loadAuthConfig({ NODE_ENV: 'test' });
    assert.equal(ok, true, output);
  });

  it('refuses malformed FRONTEND_URL syntax', () => {
    const { ok, output } = loadAuthConfig({ NODE_ENV: 'development', FRONTEND_URL: 'not a url' });
    assert.equal(ok, false);
    assert.match(output, /not a valid URL/);
  });

  it('refuses non-http(s) protocols in FRONTEND_URL', () => {
    const { ok, output } = loadAuthConfig({ NODE_ENV: 'development', FRONTEND_URL: 'ftp://panhgyrtzhs.gr' });
    assert.equal(ok, false);
    assert.match(output, /must use http:\/\/ or https:\/\//);
  });

  it('refuses FRONTEND_URL with query, fragment or credentials', () => {
    for (const bad of [
      'https://panhgyrtzhs.gr?a=1',
      'https://panhgyrtzhs.gr#top',
      'https://user:pass@panhgyrtzhs.gr',
    ]) {
      const { ok, output } = loadAuthConfig({ NODE_ENV: 'development', FRONTEND_URL: bad });
      assert.equal(ok, false, bad);
      assert.match(output, /without query, fragment or credentials/);
    }
  });

  it('refuses plain http:// FRONTEND_URL in production', () => {
    const { ok, output } = loadAuthConfig({
      NODE_ENV: 'production',
      EMAIL_TRANSPORT: 'disabled',
      BETTER_AUTH_URL: 'https://api.panhgyrtzhs.gr',
      TRUSTED_ORIGINS: 'https://panhgyrtzhs.gr',
      FRONTEND_URL: 'http://panhgyrtzhs.gr',
    });
    assert.equal(ok, false);
    assert.match(output, /must use https:\/\/ in production/);
  });
});
