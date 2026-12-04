import 'dotenv/config';
import app from './app.js';
import { purgeExpiredAuthRecords, purgeUnverifiedAccounts } from './services/authService.js';
import { purgeExpiredReservations } from './services/userEventsService.js';
import { AuthRules, ReservationRules } from './config/constants.js';
import { createGracefulShutdown, registerProcessHandlers } from './utils/lifecycle.js';

const PORT = process.env.PORT || 3000;

const server = app.listen(PORT, () => {
  console.log(`panhgyrtzhs.gr backend listening on http://localhost:${PORT}`);
  console.log(`Swagger UI available at http://localhost:${PORT}/api-docs`);
});

/**
 * Periodic auth cleanup. Runs once at startup, then every AUTH_CLEANUP_INTERVAL_MS. unref() so it
 * never keeps the process alive on its own. Each step runs even if the other one fails.
 *   - deletes accounts that never verified their email (frees their email and username, and removes
 *     accounts someone may have registered with another person's email);
 *   - deletes expired password-reset tokens and expired sessions (they would pile up in memory).
 */
async function runAuthCleanup() {
  try {
    const deleted = await purgeUnverifiedAccounts();
    if (deleted > 0) console.info(`[auth] Deleted ${deleted} unverified account(s) older than 24h.`);
  } catch (error) {
    console.error('[auth] Unverified-account cleanup failed:', error);
  }
  try {
    const { verifications, sessions } = await purgeExpiredAuthRecords();
    if (verifications + sessions > 0) {
      console.info(`[auth] Deleted ${verifications} expired token(s) and ${sessions} expired session(s).`);
    }
  } catch (error) {
    console.error('[auth] Expired token/session cleanup failed:', error);
  }
}

runAuthCleanup();
const cleanupTimer = setInterval(runAuthCleanup, AuthRules.AUTH_CLEANUP_INTERVAL_MS);
cleanupTimer.unref();

/**
 * Deletes lapsed (unpaid, expired) reservations every PURGE_INTERVAL_MS. They already hold no seats
 * (services/userEventsService.js checks the expiry everywhere); this only frees the memory.
 */
function runReservationCleanup() {
  try {
    const deleted = purgeExpiredReservations();
    if (deleted > 0) console.info(`[reservations] Deleted ${deleted} lapsed reservation(s).`);
  } catch (error) {
    console.error('[reservations] Lapsed-reservation cleanup failed:', error);
  }
}

runReservationCleanup();
const reservationTimer = setInterval(runReservationCleanup, ReservationRules.PURGE_INTERVAL_MS);
reservationTimer.unref();

// Graceful shutdown on SIGTERM/SIGINT, and a controlled exit on unexpected errors.
const shutdown = createGracefulShutdown({
  server,
  cleanup: [() => clearInterval(cleanupTimer), () => clearInterval(reservationTimer)],
});
registerProcessHandlers(shutdown);
