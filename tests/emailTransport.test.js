/**
 * Tests for M3: explicit EMAIL_TRANSPORT with safe defaults, console/memory refused in production,
 * smtp configuration checks, capped dev outbox, startup warnings.
 * Transport selection happens at module load, so each case runs in a fresh Node process.
 * Run with: npm test
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const emailUrl = new URL('../services/emailService.js', import.meta.url).href;

/**
 * Loads the email service in a fresh process, optionally sends N verification emails, and prints
 * a JSON summary on the last stdout line.
 */
function run(env, { send = 0 } = {}) {
  const code = `
    const email = await import(${JSON.stringify(emailUrl)});
    for (let i = 0; i < ${send}; i++) {
      await email.sendVerificationEmail({ to: 'user' + i + '@example.gr', username: 'u' + i, url: 'https://x.gr/usersignup?token=SECRET-TOKEN-' + i });
    }
    const outbox = email.getDevOutbox();
    console.log(JSON.stringify({ transport: email.getEmailTransport(), outbox: outbox.length, first: outbox[0]?.to ?? null, limit: email.EMAIL_OUTBOX_LIMIT }));
  `;
  const childEnv = { ...process.env, ...env };
  for (const [key, value] of Object.entries(env)) if (value === undefined) delete childEnv[key];
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: projectRoot, env: childEnv, encoding: 'utf-8' });
  const lastLine = result.stdout.trim().split('\n').at(-1);
  let summary = null;
  try {
    summary = JSON.parse(lastLine);
  } catch {
    // process failed before printing the summary
  }
  return { ...result, summary };
}

describe('default transport per NODE_ENV', () => {
  for (const [nodeEnv, expected] of [
    ['development', 'console'],
    ['test', 'memory'],
    ['production', 'disabled'],
    [undefined, 'disabled'],
    ['staging', 'disabled'],
  ]) {
    it(`NODE_ENV=${nodeEnv ?? '(unset)'} -> ${expected}`, () => {
      const result = run({ NODE_ENV: nodeEnv, EMAIL_TRANSPORT: undefined });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.summary.transport, expected);
    });
  }
});

describe('production safety', () => {
  for (const unsafe of ['console', 'memory']) {
    it(`refuses EMAIL_TRANSPORT=${unsafe} in production (server will not start)`, () => {
      const result = run({ NODE_ENV: 'production', EMAIL_TRANSPORT: unsafe });
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /not allowed in production/);
    });
  }

  it('refuses an unknown transport in any environment', () => {
    const result = run({ NODE_ENV: 'development', EMAIL_TRANSPORT: 'smtp-typo' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /EMAIL_TRANSPORT must be one of smtp, console, memory, disabled/);
  });

  it('disabled: keeps nothing and never logs the email contents or links', () => {
    const result = run({ NODE_ENV: 'production', EMAIL_TRANSPORT: undefined }, { send: 3 });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.summary.outbox, 0);
    assert.match(result.stderr, /Email delivery is disabled: "Verify your email address/);
    assert.doesNotMatch(result.stdout + result.stderr, /SECRET-TOKEN/);
  });

  it('warns at startup when email delivery is silently disabled outside production', () => {
    const result = run({ NODE_ENV: undefined, EMAIL_TRANSPORT: undefined });
    assert.match(result.stderr, /Email delivery is disabled \(EMAIL_TRANSPORT is not set and NODE_ENV is not "development" or "test"\)/);
  });

  it('warns at startup when EMAIL_TRANSPORT=disabled is set explicitly, even in production', () => {
    const result = run({ NODE_ENV: 'production', EMAIL_TRANSPORT: 'disabled' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /Email delivery is disabled \(EMAIL_TRANSPORT=disabled\)/);
  });
});

describe('smtp transport', () => {
  // An unreachable local port: the connection is refused immediately, so no email can leave the machine.
  const SMTP_ENV = {
    EMAIL_TRANSPORT: 'smtp',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: '9',
    SMTP_USER: 'user',
    SMTP_PASS: 'pass',
    EMAIL_FROM: 'noreply@panhgyrtzhs.gr',
  };

  it('is allowed in production', () => {
    const result = run({ NODE_ENV: 'production', ...SMTP_ENV });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.summary.transport, 'smtp');
  });

  it('refuses to start when an SMTP variable is missing', () => {
    const result = run({ NODE_ENV: 'production', ...SMTP_ENV, SMTP_PASS: undefined, EMAIL_FROM: '  ' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /EMAIL_TRANSPORT=smtp requires these environment variables: SMTP_PASS, EMAIL_FROM/);
  });

  for (const port of ['abc', '0', '70000', '2.5']) {
    it(`refuses to start with SMTP_PORT="${port}"`, () => {
      const result = run({ NODE_ENV: 'development', ...SMTP_ENV, SMTP_PORT: port });
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /SMTP_PORT must be a valid port number/);
    });
  }

  it('refuses the Mailtrap sandbox in production (it captures the live links instead of delivering them)', () => {
    const result = run({ NODE_ENV: 'production', ...SMTP_ENV, SMTP_HOST: 'Sandbox.smtp.mailtrap.io' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /is a testing sandbox/);
  });

  it('allows the Mailtrap sandbox outside production', () => {
    const result = run({ NODE_ENV: 'development', ...SMTP_ENV, SMTP_HOST: 'sandbox.smtp.mailtrap.io' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.summary.transport, 'smtp');
  });

  it('never keeps sent emails in the dev outbox and logs failures without the contents', () => {
    const result = run({ NODE_ENV: 'production', ...SMTP_ENV }, { send: 2 });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.summary.outbox, 0);
    assert.match(result.stderr, /Failed to send "Verify your email address/);
    assert.doesNotMatch(result.stdout + result.stderr, /SECRET-TOKEN/);
  });
});

describe('development transports', () => {
  it('console: warns at startup and prints the email with its link', () => {
    const result = run({ NODE_ENV: 'development', EMAIL_TRANSPORT: undefined }, { send: 1 });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /Development email transport/);
    assert.match(result.stdout, /\[email:dev\] To: user0@example\.gr/);
    assert.match(result.stdout, /SECRET-TOKEN-0/);
  });

  it('memory: keeps emails without printing them', () => {
    const result = run({ NODE_ENV: 'test', EMAIL_TRANSPORT: undefined }, { send: 2 });
    assert.equal(result.summary.outbox, 2);
    assert.doesNotMatch(result.stdout, /SECRET-TOKEN/);
  });

  it(`caps the dev outbox at the most recent emails (no unbounded growth)`, () => {
    const result = run({ NODE_ENV: 'test', EMAIL_TRANSPORT: undefined }, { send: 130 });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.summary.limit, 100);
    assert.equal(result.summary.outbox, 100);
    assert.equal(result.summary.first, 'user30@example.gr', 'the oldest 30 were dropped');
  });

  it('accepts an explicit override outside production', () => {
    const result = run({ NODE_ENV: 'development', EMAIL_TRANSPORT: 'Memory' });
    assert.equal(result.summary.transport, 'memory');
  });
});
