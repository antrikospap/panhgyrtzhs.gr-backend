/**
 * Tests for M3: explicit EMAIL_TRANSPORT with safe defaults, console/memory refused in production,
 * smtp configuration checks, capped dev outbox, startup warnings.
 * Transport selection happens at module load, so each case runs in a fresh Node process.
 * Run with: npm test
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const emailUrl = new URL('../services/emailService.js', import.meta.url).href;

process.env.NODE_ENV ??= 'test';

const {
  createBrevoConfig,
  createDailyQuota,
  createResendConfig,
  parseEmailAddress,
  resolveDailyLimit,
  sendViaBrevo,
  sendViaResend,
} = await import('../services/emailService.js');

/** Builds the JS snippet + child env for a fresh-process emailService run. */
function buildRunArgs(env, { send = 0 } = {}) {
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
  return { code, childEnv };
}

function parseSummary(stdout) {
  const lastLine = stdout.trim().split('\n').at(-1);
  try {
    return JSON.parse(lastLine);
  } catch {
    return null;
  }
}

/**
 * Loads the email service in a fresh process synchronously.
 */
function run(env, options) {
  const { code, childEnv } = buildRunArgs(env, options);
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: projectRoot, env: childEnv, encoding: 'utf-8' });
  return { ...result, summary: parseSummary(result.stdout) };
}

/**
 * Loads the email service in an async child process (allows a parent HTTP stub server to respond).
 */
function runAsync(env, options) {
  const { code, childEnv } = buildRunArgs(env, options);
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { cwd: projectRoot, env: childEnv });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('exit', (status) => {
      resolve({ status, stdout, stderr, summary: parseSummary(stdout) });
    });
  });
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
    assert.match(result.stderr, /EMAIL_TRANSPORT must be one of smtp, resend, brevo, console, memory, disabled/);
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

describe('HTTPS email API transports (resend & brevo)', () => {
  it('parseEmailAddress parses named, quoted, and bare senders and rejects invalid/placeholder values', () => {
    assert.deepEqual(parseEmailAddress('panhgyrtzhs.gr <noreply@panhgyrtzhs.gr>'), {
      email: 'noreply@panhgyrtzhs.gr',
      name: 'panhgyrtzhs.gr',
    });
    assert.deepEqual(parseEmailAddress('"panhgyrtzhs.gr" <noreply@panhgyrtzhs.gr>'), {
      email: 'noreply@panhgyrtzhs.gr',
      name: 'panhgyrtzhs.gr',
    });
    assert.deepEqual(parseEmailAddress('noreply@panhgyrtzhs.gr'), {
      email: 'noreply@panhgyrtzhs.gr',
    });

    for (const bad of ['', '   ', 'not-an-email', 'Name <bad>', '<sender>', 'your-email@panhgyrtzhs.gr']) {
      assert.throws(() => parseEmailAddress(bad), Error, `rejects "${bad}"`);
    }
  });

  it('createResendConfig and createBrevoConfig validate keys, placeholders, and API URLs', () => {
    assert.throws(() => createResendConfig({}), /EMAIL_TRANSPORT=resend requires/);
    assert.throws(() => createBrevoConfig({}), /EMAIL_TRANSPORT=brevo requires/);

    assert.throws(
      () => createResendConfig({ RESEND_API_KEY: 'your-resend-api-key', EMAIL_FROM: 'noreply@panhgyrtzhs.gr' }),
      /placeholder/,
    );
    assert.throws(
      () => createBrevoConfig({ BREVO_API_KEY: 'your-brevo-api-key', EMAIL_FROM: 'noreply@panhgyrtzhs.gr' }),
      /placeholder/,
    );

    assert.throws(
      () =>
        createResendConfig({
          NODE_ENV: 'production',
          RESEND_API_KEY: 're_live_123',
          EMAIL_FROM: 'noreply@panhgyrtzhs.gr',
          RESEND_API_URL: 'http://127.0.0.1:9999/emails',
        }),
      /https:\/\//,
    );
    assert.throws(
      () =>
        createBrevoConfig({
          NODE_ENV: 'development',
          BREVO_API_KEY: 'xkeysib_123',
          EMAIL_FROM: 'noreply@panhgyrtzhs.gr',
          BREVO_API_URL: 'https://api.brevo.com/v3/smtp/email?foo=bar',
        }),
      /without query, fragment or credentials/,
    );
    assert.throws(
      () =>
        createResendConfig({
          RESEND_API_KEY: 're_live_123',
          EMAIL_FROM: 'noreply@panhgyrtzhs.gr',
          RESEND_API_URL: 'not-a-url',
        }),
      /must be a valid URL/,
    );

    const resendCfg = createResendConfig({
      NODE_ENV: 'production',
      RESEND_API_KEY: 're_live_123',
      EMAIL_FROM: 'panhgyrtzhs.gr <noreply@panhgyrtzhs.gr>',
    });
    assert.equal(resendCfg.apiUrl, 'https://api.resend.com/emails');
    assert.equal(resendCfg.from, 'panhgyrtzhs.gr <noreply@panhgyrtzhs.gr>');

    const brevoCfg = createBrevoConfig({
      NODE_ENV: 'production',
      BREVO_API_KEY: 'xkeysib_123',
      EMAIL_FROM: 'panhgyrtzhs.gr <noreply@panhgyrtzhs.gr>',
    });
    assert.equal(brevoCfg.apiUrl, 'https://api.brevo.com/v3/smtp/email');
    assert.deepEqual(brevoCfg.sender, { email: 'noreply@panhgyrtzhs.gr', name: 'panhgyrtzhs.gr' });
  });

  it('sendViaResend and sendViaBrevo send the expected HTTPS POST payloads and throw on non-2xx', async () => {
    const calls = [];
    const okFetch = async (url, init) => {
      calls.push({ url, init: { ...init, body: JSON.parse(init.body) } });
      return { ok: true, status: 200 };
    };

    await sendViaResend(
      { apiKey: 're_test_key', from: 'panhgyrtzhs.gr <noreply@panhgyrtzhs.gr>', apiUrl: 'https://api.resend.com/emails' },
      { to: 'u@example.gr', subject: 'Hello', text: 'World' },
      okFetch,
    );
    assert.equal(calls[0].url, 'https://api.resend.com/emails');
    assert.equal(calls[0].init.method, 'POST');
    assert.equal(calls[0].init.headers.Authorization, 'Bearer re_test_key');
    assert.deepEqual(calls[0].init.body, {
      from: 'panhgyrtzhs.gr <noreply@panhgyrtzhs.gr>',
      to: ['u@example.gr'],
      subject: 'Hello',
      text: 'World',
    });

    await sendViaBrevo(
      { apiKey: 'xkeysib_test_key', sender: { name: 'panhgyrtzhs.gr', email: 'noreply@panhgyrtzhs.gr' }, apiUrl: 'https://api.brevo.com/v3/smtp/email' },
      { to: 'u@example.gr', subject: 'Hello', text: 'World' },
      okFetch,
    );
    assert.equal(calls[1].url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(calls[1].init.headers['api-key'], 'xkeysib_test_key');
    assert.deepEqual(calls[1].init.body, {
      sender: { name: 'panhgyrtzhs.gr', email: 'noreply@panhgyrtzhs.gr' },
      to: [{ email: 'u@example.gr' }],
      subject: 'Hello',
      textContent: 'World',
    });

    const failFetch = async () => ({ ok: false, status: 422 });
    await assert.rejects(
      () => sendViaResend({ apiKey: 'k', from: 'a@b.gr', apiUrl: 'https://api.resend.com/emails' }, { to: 'u@example.gr', subject: 'S', text: 'T' }, failFetch),
      /Resend API responded with HTTP 422/,
    );
    await assert.rejects(
      () => sendViaBrevo({ apiKey: 'k', sender: { email: 'a@b.gr' }, apiUrl: 'https://api.brevo.com/v3/smtp/email' }, { to: 'u@example.gr', subject: 'S', text: 'T' }, failFetch),
      /Brevo API responded with HTTP 422/,
    );
  });

  it('allows resend and brevo in production and refuses missing or placeholder keys', () => {
    const okResend = run({
      NODE_ENV: 'production',
      EMAIL_TRANSPORT: 'resend',
      RESEND_API_KEY: 're_real_key',
      EMAIL_FROM: 'panhgyrtzhs.gr <noreply@panhgyrtzhs.gr>',
    });
    assert.equal(okResend.status, 0, okResend.stderr);
    assert.equal(okResend.summary.transport, 'resend');

    const okBrevo = run({
      NODE_ENV: 'production',
      EMAIL_TRANSPORT: 'brevo',
      BREVO_API_KEY: 'xkeysib_real_key',
      EMAIL_FROM: 'panhgyrtzhs.gr <noreply@panhgyrtzhs.gr>',
    });
    assert.equal(okBrevo.status, 0, okBrevo.stderr);
    assert.equal(okBrevo.summary.transport, 'brevo');

    const badResend = run({
      NODE_ENV: 'production',
      EMAIL_TRANSPORT: 'resend',
      RESEND_API_KEY: 'your-resend-api-key',
      EMAIL_FROM: 'noreply@panhgyrtzhs.gr',
    });
    assert.notEqual(badResend.status, 0);
    assert.match(badResend.stderr, /placeholder/);

    const missingBrevo = run({
      NODE_ENV: 'production',
      EMAIL_TRANSPORT: 'brevo',
      BREVO_API_KEY: undefined,
      EMAIL_FROM: 'noreply@panhgyrtzhs.gr',
    });
    assert.notEqual(missingBrevo.status, 0);
    assert.match(missingBrevo.stderr, /EMAIL_TRANSPORT=brevo requires/);
  });

  it('delivers via local HTTP stub for resend and brevo, and redacts failures without storing in devOutbox', async () => {
    const received = [];
    let statusToReturn = 200;

    const stub = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        received.push({ url: req.url, headers: req.headers, body: JSON.parse(body) });
        res.statusCode = statusToReturn;
        res.end('{}');
      });
    });

    await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
    const port = stub.address().port;

    try {
      // 1. Successful Resend delivery
      const resendOk = await runAsync({
        NODE_ENV: 'development',
        EMAIL_TRANSPORT: 'resend',
        RESEND_API_KEY: 're_secret_key_xyz',
        EMAIL_FROM: 'panhgyrtzhs.gr <noreply@panhgyrtzhs.gr>',
        RESEND_API_URL: `http://127.0.0.1:${port}/emails`,
      }, { send: 1 });
      assert.equal(resendOk.status, 0, resendOk.stderr);
      assert.equal(resendOk.summary.transport, 'resend');
      assert.equal(resendOk.summary.outbox, 0);
      assert.equal(received[0].url, '/emails');
      assert.equal(received[0].headers.authorization, 'Bearer re_secret_key_xyz');
      assert.equal(received[0].body.to[0], 'user0@example.gr');

      // 2. Successful Brevo delivery
      const brevoOk = await runAsync({
        NODE_ENV: 'development',
        EMAIL_TRANSPORT: 'brevo',
        BREVO_API_KEY: 'xkeysib_secret_key_xyz',
        EMAIL_FROM: 'panhgyrtzhs.gr <noreply@panhgyrtzhs.gr>',
        BREVO_API_URL: `http://127.0.0.1:${port}/v3/smtp/email`,
      }, { send: 1 });
      assert.equal(brevoOk.status, 0, brevoOk.stderr);
      assert.equal(brevoOk.summary.transport, 'brevo');
      assert.equal(brevoOk.summary.outbox, 0);
      assert.equal(received[1].url, '/v3/smtp/email');
      assert.equal(received[1].headers['api-key'], 'xkeysib_secret_key_xyz');
      assert.deepEqual(received[1].body.sender, { email: 'noreply@panhgyrtzhs.gr', name: 'panhgyrtzhs.gr' });

      // 3. HTTP 500 failure logs cleanly without leaking tokens or API keys
      statusToReturn = 500;
      const resendFail = await runAsync({
        NODE_ENV: 'development',
        EMAIL_TRANSPORT: 'resend',
        RESEND_API_KEY: 're_secret_key_xyz',
        EMAIL_FROM: 'noreply@panhgyrtzhs.gr',
        RESEND_API_URL: `http://127.0.0.1:${port}/emails`,
      }, { send: 1 });
      assert.equal(resendFail.status, 0, resendFail.stderr);
      assert.match(resendFail.stderr, /Failed to send "Verify your email address.*HTTP 500/);
      assert.doesNotMatch(resendFail.stdout + resendFail.stderr, /SECRET-TOKEN|re_secret_key_xyz/);

      const brevoFail = await runAsync({
        NODE_ENV: 'development',
        EMAIL_TRANSPORT: 'brevo',
        BREVO_API_KEY: 'xkeysib_secret_key_xyz',
        EMAIL_FROM: 'noreply@panhgyrtzhs.gr',
        BREVO_API_URL: `http://127.0.0.1:${port}/v3/smtp/email`,
      }, { send: 1 });
      assert.equal(brevoFail.status, 0, brevoFail.stderr);
      assert.match(brevoFail.stderr, /Failed to send "Verify your email address.*HTTP 500/);
      assert.doesNotMatch(brevoFail.stdout + brevoFail.stderr, /SECRET-TOKEN|xkeysib_secret_key_xyz/);
    } finally {
      await new Promise((resolve) => stub.close(resolve));
    }
  });
});

describe('EMAIL_DAILY_LIMIT (daily sending cap)', () => {
  it('resolveDailyLimit accepts positive integers, returns null when unset, and rejects invalid values', () => {
    assert.equal(resolveDailyLimit({}), null);
    assert.equal(resolveDailyLimit({ EMAIL_DAILY_LIMIT: '' }), null);
    assert.equal(resolveDailyLimit({ EMAIL_DAILY_LIMIT: '   ' }), null);
    assert.equal(resolveDailyLimit({ EMAIL_DAILY_LIMIT: '250' }), 250);

    for (const bad of ['0', '-1', 'abc', '12.5']) {
      assert.throws(
        () => resolveDailyLimit({ EMAIL_DAILY_LIMIT: bad }),
        /EMAIL_DAILY_LIMIT must be a positive integer/,
        `rejects "${bad}"`,
      );
    }
  });

  it('createDailyQuota enforces the cap per UTC day and resets at UTC midnight', () => {
    let now = new Date('2026-12-04T23:59:50.000Z');
    const quota = createDailyQuota(2, () => now);

    assert.deepEqual(quota.status(), { day: '2026-12-04', count: 0, limit: 2 });
    assert.deepEqual(quota.consume(), { allowed: true, count: 1, limit: 2 });
    assert.deepEqual(quota.consume(), { allowed: true, count: 2, limit: 2 });
    assert.deepEqual(quota.consume(), { allowed: false, count: 2, limit: 2 });

    // Cross UTC midnight -> counter resets cleanly
    now = new Date('2026-12-05T00:00:01.000Z');
    assert.deepEqual(quota.status(), { day: '2026-12-05', count: 0, limit: 2 });
    assert.deepEqual(quota.consume(), { allowed: true, count: 1, limit: 2 });

    const unlimited = createDailyQuota(null, () => now);
    assert.deepEqual(unlimited.status(), { day: '2026-12-05', count: 0, limit: null });
    assert.deepEqual(unlimited.consume(), { allowed: true, count: 0, limit: null });
  });

  it('refuses invalid EMAIL_DAILY_LIMIT at startup', () => {
    for (const bad of ['0', 'abc']) {
      const result = run({ NODE_ENV: 'test', EMAIL_DAILY_LIMIT: bad });
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /EMAIL_DAILY_LIMIT must be a positive integer/);
    }
  });

  it('stops sending once EMAIL_DAILY_LIMIT is reached (memory transport) without leaking contents', () => {
    const result = run({ NODE_ENV: 'test', EMAIL_TRANSPORT: 'memory', EMAIL_DAILY_LIMIT: '2' }, { send: 5 });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.summary.outbox, 2);
    assert.match(result.stderr, /Daily email limit \(2\) reached: "Verify your email address/);
    assert.doesNotMatch(result.stdout + result.stderr, /SECRET-TOKEN/);
  });

  it('stops outbound HTTP calls to Brevo once EMAIL_DAILY_LIMIT is reached', async () => {
    const received = [];
    const stub = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        received.push(JSON.parse(body));
        res.statusCode = 200;
        res.end('{}');
      });
    });

    await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
    const port = stub.address().port;

    try {
      const result = await runAsync({
        NODE_ENV: 'development',
        EMAIL_TRANSPORT: 'brevo',
        BREVO_API_KEY: 'xkeysib_secret_key_xyz',
        EMAIL_FROM: 'panhgyrtzhs.gr <noreply@panhgyrtzhs.gr>',
        BREVO_API_URL: `http://127.0.0.1:${port}/v3/smtp/email`,
        EMAIL_DAILY_LIMIT: '2',
      }, { send: 4 });

      assert.equal(result.status, 0, result.stderr);
      assert.equal(received.length, 2, 'only 2 outbound HTTP calls were made');
      assert.match(result.stderr, /Daily email limit \(2\) reached: "Verify your email address/);
      assert.doesNotMatch(result.stdout + result.stderr, /SECRET-TOKEN|xkeysib_secret_key_xyz/);
    } finally {
      await new Promise((resolve) => stub.close(resolve));
    }
  });
});
