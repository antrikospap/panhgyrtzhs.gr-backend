/**
 * Local dev/testing helper: signs the pre-seeded mock sessions in data/mockSessions.js using
 * BETTER_AUTH_SECRET from .env and writes the resulting <token, signature> pairs to:
 *   - panhgyrtzhs.gr-backend/data/mock-session-cookies.local.json (full details for manual testing)
 *   - panhgyrtzhs.gr-frontend/cypress.env.json (merges into "mockSessionCookies" for Cypress)
 *
 * Run with: node scripts/generate-mock-cookies.js
 * Never prints BETTER_AUTH_SECRET.
 */
import { createHmac } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { users } from '../data/users.js';
import { mockSessions } from '../data/mockSessions.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_DIR = path.join(__dirname, '..');
const FRONTEND_DIR = path.join(BACKEND_DIR, '..', 'panhgyrtzhs.gr-frontend');

const ENV_FILE = path.join(BACKEND_DIR, '.env');
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

const BACKEND_COOKIE_FILE = path.join(BACKEND_DIR, 'data', 'mock-session-cookies.local.json');
const FRONTEND_CYPRESS_ENV_FILE = path.join(FRONTEND_DIR, 'cypress.env.json');
const FRONTEND_CYPRESS_ENV_EXAMPLE = path.join(FRONTEND_DIR, 'cypress.env.example.json');
const COOKIE_NAME = 'better-auth.session_token';

function signToken(token, secret) {
  return createHmac('sha256', secret).update(token).digest('base64');
}

function main() {
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  if (!secret) {
    console.error('BETTER_AUTH_SECRET is not set in .env. Cannot sign mock session cookies.');
    process.exit(1);
  }

  const usersById = new Map(users.map((u) => [String(u.id), u]));
  const grouped = new Map();

  for (const session of mockSessions) {
    const user = usersById.get(session.userId);
    if (!user) {
      console.error(`Unknown userId "${session.userId}" in data/mockSessions.js (session ${session.id}).`);
      process.exit(1);
    }

    const signature = signToken(session.token, secret);
    const cookieValue = encodeURIComponent(`${session.token}.${signature}`);
    const cookieHeader = `${COOKIE_NAME}=${cookieValue}`;

    if (!grouped.has(session.userId)) {
      grouped.set(session.userId, {
        userId: Number(user.id),
        username: user.username,
        email: user.email,
        role: user.role,
        sessions: [],
      });
    }

    grouped.get(session.userId).sessions.push({
      sessionId: session.id,
      device: session.device,
      ipAddress: session.ipAddress,
      userAgent: session.userAgent,
      token: session.token,
      signature,
      cookieValue,
      cookieHeader,
    });
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    cookieName: COOKIE_NAME,
    users: [...grouped.values()],
  };
  const json = `${JSON.stringify(payload, null, 2)}\n`;

  writeFileSync(BACKEND_COOKIE_FILE, json, 'utf-8');
  const outputs = [BACKEND_COOKIE_FILE];

  if (existsSync(FRONTEND_DIR)) {
    let existingEnv = {};
    if (existsSync(FRONTEND_CYPRESS_ENV_FILE)) {
      existingEnv = JSON.parse(readFileSync(FRONTEND_CYPRESS_ENV_FILE, 'utf-8'));
    } else if (existsSync(FRONTEND_CYPRESS_ENV_EXAMPLE)) {
      existingEnv = JSON.parse(readFileSync(FRONTEND_CYPRESS_ENV_EXAMPLE, 'utf-8'));
    }

    const mockSessionCookies = Object.fromEntries(
      [...grouped.values()].map((entry) => [
        entry.username,
        entry.sessions.map(({ token, signature }) => ({ token, signature })),
      ]),
    );

    const updatedEnv = { ...existingEnv, mockSessionCookies };
    writeFileSync(FRONTEND_CYPRESS_ENV_FILE, `${JSON.stringify(updatedEnv, null, 2)}\n`, 'utf-8');
    outputs.push(FRONTEND_CYPRESS_ENV_FILE);
  }

  console.log(`Generated ${mockSessions.length} signed session cookies for ${grouped.size} users.`);
  for (const out of outputs) console.log(`Wrote ${out}`);
}

main();
