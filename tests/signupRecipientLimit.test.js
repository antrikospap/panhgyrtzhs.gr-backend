/**
 * The sign-up routes send an email to the target address (verification link, or a notice for a
 * registered email), so besides the per-IP signupLimiter they are limited per TARGET email
 * (emailRecipientLimiter): nobody can flood one inbox, even from many IPs. The per-IP limit is set
 * high here to stand for "many IPs"; the per-recipient limit is low.
 * The counter is shared with the other email routes (resend verification, password reset).
 * Run with: npm test
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.SIGNUP_RATE_LIMIT_MAX = '100';
process.env.EMAIL_RATE_LIMIT_MAX = '100';
process.env.EMAIL_RECIPIENT_RATE_LIMIT_MAX = '3';

const { startServer, apiClient } = await import('./helpers.js');
const { getDevOutbox } = await import('../services/emailService.js');

let server;
let api;

before(async () => {
  server = await startServer();
  api = apiClient(server.baseUrl);
});

after(() => server.close());

const userSignUp = (email, n) => api('/usersignup', { method: 'POST', body: { username: `flood_${n}`, email, password: 'Flood-Passw0rd!' } });
const providerSignUp = (email, n) =>
  api('/providersignup', {
    method: 'POST',
    body: {
      fullName: 'Flood Test', organization: `Flood Org ${n}`, email, phone: '2101234567', area: 'Αθήνα',
      password: 'Flood-Passw0rd!', verificationFiles: ['https://example.gr/doc.pdf'],
    },
  });

describe('per-recipient limit on sign-up emails', () => {
  it('allows 3 sign-ups to one address, then answers 429 and sends nothing more', async () => {
    const email = 'flooded.inbox@example.gr';
    for (let n = 1; n <= 3; n++) assert.equal((await userSignUp(email, n)).status, 201, `sign-up ${n}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const sent = getDevOutbox().filter((m) => m.to === email).length;

    const limited = await userSignUp(email, 4);
    assert.equal(limited.status, 429);
    assert.equal((await limited.json()).error, 'TOO_MANY_REQUESTS');
    assert.equal((await providerSignUp(email, 5)).status, 429, 'provider sign-up shares the counter');
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(getDevOutbox().filter((m) => m.to === email).length, sent, 'no email after the limit');
  });

  it('counts the address case-insensitively and shares the counter with the other email routes', async () => {
    const email = 'shared.counter@example.gr';
    assert.equal((await providerSignUp(email, 1)).status, 201);
    assert.equal((await userSignUp('Shared.Counter@Example.gr', 2)).status, 201);
    assert.equal((await api('/password-reset', { method: 'POST', body: { email } })).status, 200);
    assert.equal((await api('/usersignup/resend-verification', { method: 'POST', body: { email } })).status, 429);
  });

  it('keeps counting other addresses separately', async () => {
    assert.equal((await userSignUp('someone.else@example.gr', 9)).status, 201);
  });

  it('does not count invalid requests (validation runs first)', async () => {
    const email = 'invalid.first@example.gr';
    for (let n = 0; n < 5; n++) {
      const res = await api('/usersignup', { method: 'POST', body: { username: 'x', email, password: 'Flood-Passw0rd!' } });
      assert.equal(res.status, 400);
    }
    assert.equal((await userSignUp(email, 10)).status, 201, 'the 400s used none of the 3 allowed');
  });
});
