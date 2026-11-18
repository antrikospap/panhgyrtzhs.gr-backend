import { AuthRules } from '../config/constants.js';
import { isValidUsername } from './validators.js';

/**
 * Builds a readable username for an account whose owner never chose one (provider sign-up): the
 * organization name transliterated from Greek to Latin, e.g.
 *   "Πολιτιστικός Σύλλογος Χανίων" -> "politistikos_syllogos"   (cut at a word, see BASE_MAX_LENGTH)
 *   "Rock Fest Productions"        -> "rock_fest_productions"
 * Uniqueness is checked by the caller against the account store (see uniqueUsernameCandidates).
 */

/** Room left for a uniqueness suffix such as "_12" within USERNAME_MAX_LENGTH. */
const BASE_MAX_LENGTH = AuthRules.USERNAME_MAX_LENGTH - 4;

/** Two-letter Greek combinations that transliterate as a unit (checked before single letters). */
const GREEK_DIGRAPHS = Object.freeze({ ου: 'ou', αυ: 'av', ευ: 'ev', γγ: 'ng', γκ: 'gk', μπ: 'mp', ντ: 'nt' });

/** Greek letters to Latin (ELOT 743 style, simplified). Accents are removed before the lookup. */
const GREEK_LETTERS = Object.freeze({
  α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'm',
  ν: 'n', ξ: 'x', ο: 'o', π: 'p', ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'y', φ: 'f', χ: 'ch', ψ: 'ps', ω: 'o',
});

/**
 * Transliterates Greek text to Latin letters; other characters are kept as they are.
 * @param {string} text
 * @returns {string} lowercase, without accents
 */
export function transliterateGreek(text) {
  const plain = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  let out = '';
  for (let i = 0; i < plain.length; i++) {
    const pair = plain.slice(i, i + 2);
    if (GREEK_DIGRAPHS[pair]) {
      out += GREEK_DIGRAPHS[pair];
      i++;
    } else {
      out += GREEK_LETTERS[plain[i]] ?? plain[i];
    }
  }
  return out;
}

/**
 * Turns any text into a username-safe slug: [a-z0-9] runs joined by "_", at most BASE_MAX_LENGTH
 * characters, cut at a word boundary when possible.
 * @param {string} text
 * @returns {string} possibly empty
 */
function slugify(text) {
  const slug = transliterateGreek(text).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (slug.length <= BASE_MAX_LENGTH) return slug;
  const cut = slug.slice(0, BASE_MAX_LENGTH);
  const lastBreak = cut.lastIndexOf('_');
  return (lastBreak >= AuthRules.USERNAME_MIN_LENGTH ? cut.slice(0, lastBreak) : cut).replace(/_+$/, '');
}

/**
 * The preferred username for an organization: its slug, else the email's local part, else "provider".
 * Always a valid username (isValidUsername).
 * @param {string} organization
 * @param {string} email
 * @returns {string}
 */
export function usernameBase(organization, email) {
  for (const source of [organization, email.split('@')[0]]) {
    const slug = slugify(source ?? '');
    if (slug.length >= AuthRules.USERNAME_MIN_LENGTH) return slug;
  }
  return 'provider';
}

/**
 * The candidates to try in order: "base", "base_2", "base_3"... (each a valid username).
 * @param {string} base - from usernameBase
 * @param {number} [max=100]
 * @returns {Generator<string>}
 */
export function* uniqueUsernameCandidates(base, max = 100) {
  for (let n = 1; n <= max; n++) {
    const candidate = n === 1 ? base : `${base}_${n}`;
    if (isValidUsername(candidate)) yield candidate;
  }
}
