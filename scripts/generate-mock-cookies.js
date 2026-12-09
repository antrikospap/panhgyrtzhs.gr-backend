/**
 * Local dev/testing helper: signs the pre-seeded mock sessions in data/mockSessions.js using
 * BETTER_AUTH_SECRET from .env and writes the resulting <token>, <signature>, and cookie values
 * to local git-ignored JSON files for manual testing / Cypress fixtures.
 *
 * Run with: node scripts/generate-mock-cookies.js
 * Never prints BETTER_AUTH_SECRET.
 */
import 'dotenv/config';
import { createHmac } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { users } from '../data/users.js';
import { mockSessions } from '../data/mockSessions.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_DIR = path.join(__dirname, '..');
const FRONTEND_DIR = path.join(BACKEND_DIR, '..', 'panhgyrtzhs.gr-frontend');

const BACKEND_COOKIE_FILE = path.join(BACKEND_DIR, 'data', 'mock-session-cookies.local.json');
const FRONTEND_FIXTURE_FILE = path.join(FRONTEND_DIR, 'cypress', 'fixtures', 'mock-session-cookies.local.json');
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
    mkdirSync(path.dirname(FRONTEND_FIXTURE_FILE), { recursive: true });
    writeFileSync(FRONTEND_FIXTURE_FILE, json, 'utf-8');
    outputs.push(FRONTEND_FIXTURE_FILE);
  }

  console.log(`Generated ${mockSessions.length} signed session cookies for ${grouped.size} users.`);
  for (const out of outputs) console.log(`Wrote ${out}`);
}

main();
