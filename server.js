import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import app from './app.js';
import { purgeExpiredAuthRecords, purgeUnverifiedAccounts } from './services/authService.js';
import { purgeExpiredReservations } from './services/userEventsService.js';
import { AuthRules, ReservationRules } from './config/constants.js';
import { createGracefulShutdown, registerProcessHandlers } from './utils/lifecycle.js';

/**
 * Periodic auth cleanup. Runs once at startup, then every AUTH_CLEANUP_INTERVAL_MS. Each step
 * runs even if the other one fails.
 *   - deletes accounts that never verified their email (frees their email and username, and removes
 *     accounts someone may have registered with another person's email);
 *   - deletes expired password-reset tokens and expired sessions (they would pile up in memory).
 */
export async function runAuthCleanup({
  purgeUnverified = purgeUnverifiedAccounts,
  purgeExpired = purgeExpiredAuthRecords,
  logger = console,
} = {}) {
  try {
    const deleted = await purgeUnverified();
    if (deleted > 0) logger.info(`[auth] Deleted ${deleted} unverified account(s) older than 24h.`);
  } catch (error) {
    logger.error('[auth] Unverified-account cleanup failed:', error);
  }
  try {
    const { verifications, sessions } = await purgeExpired();
    if (verifications + sessions > 0) {
      logger.info(`[auth] Deleted ${verifications} expired token(s) and ${sessions} expired session(s).`);
    }
  } catch (error) {
    logger.error('[auth] Expired token/session cleanup failed:', error);
  }
}

/**
 * Deletes lapsed (unpaid, expired) reservations every PURGE_INTERVAL_MS. They already hold no seats
 * (services/userEventsService.js checks the expiry everywhere); this only frees the memory.
 */
export function runReservationCleanup({
  purgeExpired = purgeExpiredReservations,
  logger = console,
} = {}) {
  try {
    const deleted = purgeExpired();
    if (deleted > 0) logger.info(`[reservations] Deleted ${deleted} lapsed reservation(s).`);
  } catch (error) {
    logger.error('[reservations] Lapsed-reservation cleanup failed:', error);
  }
}

/**
 * Starts the HTTP server, schedules the periodic cleanup timers (unref'd so they never keep the
 * process alive on their own), and registers graceful shutdown handlers.
 */
export function startAppServer({
  port = process.env.PORT !== undefined && process.env.PORT !== '' ? Number(process.env.PORT) : 3000,
  appInstance = app,
  authCleanup = () => runAuthCleanup(),
  reservationCleanup = () => runReservationCleanup(),
  authIntervalMs = AuthRules.AUTH_CLEANUP_INTERVAL_MS,
  reservationIntervalMs = ReservationRules.PURGE_INTERVAL_MS,
  proc = process,
  exit,
  logger = console,
  registerHandlers = true,
} = {}) {
  const server = appInstance.listen(port, () => {
    const boundPort = server.address()?.port ?? port;
    logger.log(`panhgyrtzhs.gr backend listening on http://localhost:${boundPort}`);
    logger.log(`Swagger UI available at http://localhost:${boundPort}/api-docs`);
  });

  authCleanup();
  const cleanupTimer = setInterval(authCleanup, authIntervalMs);
  cleanupTimer.unref();

  reservationCleanup();
  const reservationTimer = setInterval(reservationCleanup, reservationIntervalMs);
  reservationTimer.unref();

  // Graceful shutdown on SIGTERM/SIGINT, and a controlled exit on unexpected errors.
  const shutdown = createGracefulShutdown({
    server,
    cleanup: [() => clearInterval(cleanupTimer), () => clearInterval(reservationTimer)],
    ...(exit && { exit }),
    logger,
  });

  if (registerHandlers) {
    registerProcessHandlers(shutdown, { proc, logger });
  }

  return { server, shutdown, cleanupTimer, reservationTimer };
}

/**
 * True when this file is the Node entry point (`node server.js`), false when imported by tests.
 */
export function isMainModule(entryArg = process.argv[1], moduleUrl = import.meta.url) {
  if (!entryArg) return false;
  const entryPath = path.resolve(entryArg);
  const selfPath = fileURLToPath(moduleUrl);
  return process.platform === 'win32'
    ? entryPath.toLowerCase() === selfPath.toLowerCase()
    : entryPath === selfPath;
}

if (isMainModule()) {
  startAppServer();
}
