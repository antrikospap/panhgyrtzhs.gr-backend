import 'dotenv/config';
import app from './app.js';
import { purgeUnverifiedAccounts } from './services/authService.js';
import { AuthRules } from './config/constants.js';
import { createGracefulShutdown, registerProcessHandlers } from './utils/lifecycle.js';

const PORT = process.env.PORT || 3000;

const server = app.listen(PORT, () => {
  console.log(`panhgyrtzhs.gr backend listening on http://localhost:${PORT}`);
  console.log(`Swagger UI available at http://localhost:${PORT}/api-docs`);
});

/**
 * Periodically deletes accounts that never verified their email (frees their email and username,
 * and removes accounts someone may have registered with another person's email).
 * Runs once at startup, then every UNVERIFIED_CLEANUP_INTERVAL_MS. unref() so it never keeps the
 * process alive on its own.
 */
async function runUnverifiedCleanup() {
  try {
    const deleted = await purgeUnverifiedAccounts();
    if (deleted > 0) console.info(`[auth] Deleted ${deleted} unverified account(s) older than 24h.`);
  } catch (error) {
    console.error('[auth] Unverified-account cleanup failed:', error);
  }
}

runUnverifiedCleanup();
const cleanupTimer = setInterval(runUnverifiedCleanup, AuthRules.UNVERIFIED_CLEANUP_INTERVAL_MS);
cleanupTimer.unref();

// Graceful shutdown on SIGTERM/SIGINT, and a controlled exit on unexpected errors.
const shutdown = createGracefulShutdown({ server, cleanup: [() => clearInterval(cleanupTimer)] });
registerProcessHandlers(shutdown);
