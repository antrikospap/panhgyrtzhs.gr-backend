import argon2 from 'argon2';

/**
 * Argon2id parameters used for every password hash in the project
 * (OWASP minimum recommendation: 19 MiB memory, 2 iterations, 1 lane).
 * The salt is generated randomly by the library for each hash.
 */
export const ARGON2_OPTIONS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
});

/**
 * Hashes a plaintext password with Argon2id.
 * @param {string} password
 * @returns {Promise<string>} the full PHC string ($argon2id$...)
 */
export function hashPassword(password) {
  return argon2.hash(password, ARGON2_OPTIONS);
}

/**
 * Verifies a plaintext password against an Argon2 hash.
 * Returns false (instead of throwing) when the hash is malformed.
 * @param {{hash: string, password: string}} data
 * @returns {Promise<boolean>}
 */
export async function verifyPassword({ hash, password }) {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}
