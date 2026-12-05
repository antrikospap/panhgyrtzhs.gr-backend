/**
 * Edge-case unit tests for utils/emailTokens.js, utils/password.js, and utils/usernames.js.
 * Run with: npm test
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EmailTokenPurpose, emailTokenPurpose, readEmailTokenPayload } from '../utils/emailTokens.js';
import { hashPassword, verifyPassword } from '../utils/password.js';
import { usernameBase } from '../utils/usernames.js';
import { isValidUsername } from '../utils/validators.js';

function fakeJwt(payload) {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  return `header.${encoded}.sig`;
}

describe('utils/emailTokens', () => {
  it('readEmailTokenPayload returns null for non-strings, wrong segments, invalid JSON, or array payloads', () => {
    assert.equal(readEmailTokenPayload(null), null);
    assert.equal(readEmailTokenPayload(123), null);
    assert.equal(readEmailTokenPayload('a.b'), null);
    assert.equal(readEmailTokenPayload('a.!!!.c'), null);
    assert.equal(readEmailTokenPayload(fakeJwt(['not-an-object'])), null);
  });

  it('emailTokenPurpose classifies valid token payloads and returns null for malformed/legacy ones', () => {
    assert.equal(emailTokenPurpose('bad-token'), null);
    assert.equal(emailTokenPurpose(fakeJwt({ email: 'a@b.gr' })), EmailTokenPurpose.SIGN_UP);
    assert.equal(
      emailTokenPurpose(fakeJwt({ email: 'a@b.gr', updateTo: 'c@d.gr', requestType: EmailTokenPurpose.EMAIL_CHANGE_CONFIRMATION })),
      EmailTokenPurpose.EMAIL_CHANGE_CONFIRMATION,
    );
    assert.equal(
      emailTokenPurpose(fakeJwt({ email: 'a@b.gr', updateTo: 'c@d.gr', requestType: EmailTokenPurpose.EMAIL_CHANGE_VERIFICATION })),
      EmailTokenPurpose.EMAIL_CHANGE_VERIFICATION,
    );
    assert.equal(emailTokenPurpose(fakeJwt({ email: 'a@b.gr', updateTo: 'c@d.gr' })), null);
  });
});

describe('utils/password', () => {
  it('verifies matching passwords, rejects wrong passwords, and returns false on malformed hashes', async () => {
    const hash = await hashPassword('Correct-Horse-Battery-1');
    assert.equal(await verifyPassword({ hash, password: 'Correct-Horse-Battery-1' }), true);
    assert.equal(await verifyPassword({ hash, password: 'Wrong-Password' }), false);
    assert.equal(await verifyPassword({ hash: 'not-a-valid-argon2-hash', password: 'secret' }), false);
  });
});

describe('utils/usernames', () => {
  it('falls back to email local part or "provider", and cuts long single-word names cleanly', () => {
    assert.equal(usernameBase('!!!', 'a@example.gr'), 'provider');
    assert.equal(usernameBase('!!!', 'valid_local@example.gr'), 'valid_local');

    const longSingleWord = usernameBase('A'.repeat(40), 'org@example.gr');
    assert.equal(isValidUsername(longSingleWord), true);
    assert.ok(longSingleWord.length <= 26);
  });
});
