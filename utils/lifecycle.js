/**
 * Process lifecycle: graceful shutdown and last-resort error handlers (wired up in server.js).
 */

/** Default time allowed for in-flight requests to finish before the process is forced to exit. */
export const SHUTDOWN_TIMEOUT_MS = 10_000;

/** How often idle keep-alive connections are closed while shutting down. */
const IDLE_SWEEP_INTERVAL_MS = 100;

/**
 * Creates the shutdown routine for an HTTP server.
 *
 * On the first call it: runs the cleanup callbacks (e.g. stops timers), stops accepting new
 * connections, closes idle keep-alive connections, lets in-flight requests finish, then exits with
 * `exitCode`. If the server has not closed within `timeoutMs`, it exits with code 1. Later calls are
 * ignored (e.g. a second Ctrl+C or an error during shutdown).
 *
 * @param {Object} options
 * @param {import('http').Server} options.server
 * @param {Array<() => void>} [options.cleanup] - synchronous cleanup callbacks
 * @param {number} [options.timeoutMs]
 * @param {(code: number) => void} [options.exit] - process.exit (injectable for tests)
 * @param {Pick<Console, 'info'|'error'>} [options.logger]
 * @returns {(reason: string, exitCode?: number) => void}
 */
export function createGracefulShutdown({
  server,
  cleanup = [],
  timeoutMs = SHUTDOWN_TIMEOUT_MS,
  exit = (code) => process.exit(code),
  logger = console,
}) {
  let shuttingDown = false;

  return function shutdown(reason, exitCode = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`[server] ${reason}: shutting down gracefully...`);

    for (const callback of cleanup) {
      try {
        callback();
      } catch (error) {
        logger.error('[server] Cleanup step failed:', error);
      }
    }

    const forceExit = setTimeout(() => {
      logger.error(`[server] Requests did not finish within ${timeoutMs} ms: forcing exit.`);
      exit(1);
    }, timeoutMs);
    forceExit.unref();

    // Keep-alive connections become idle when their in-flight request finishes; close them as soon
    // as that happens instead of waiting for the keep-alive timeout.
    const idleSweep = setInterval(() => server.closeIdleConnections?.(), IDLE_SWEEP_INTERVAL_MS);
    idleSweep.unref();

    server.close((error) => {
      clearTimeout(forceExit);
      clearInterval(idleSweep);
      if (error) {
        logger.error('[server] Error while closing the HTTP server:', error);
        exit(1);
        return;
      }
      logger.info('[server] HTTP server closed.');
      exit(exitCode);
    });
    server.closeIdleConnections?.();
  };
}

/**
 * Registers the process-level handlers:
 *   SIGTERM / SIGINT    -> graceful shutdown, exit code 0
 *   unhandledRejection  -> log, graceful shutdown, exit code 1
 *   uncaughtException   -> log, graceful shutdown, exit code 1 (the process state is unknown,
 *                          so it must not keep serving requests)
 *
 * @param {(reason: string, exitCode?: number) => void} shutdown - from createGracefulShutdown
 * @param {{proc?: NodeJS.Process, logger?: Pick<Console, 'error'>}} [options]
 */
export function registerProcessHandlers(shutdown, { proc = process, logger = console } = {}) {
  proc.on('SIGTERM', () => shutdown('SIGTERM received'));
  proc.on('SIGINT', () => shutdown('SIGINT received'));
  proc.on('unhandledRejection', (reason) => {
    logger.error('[server] Unhandled promise rejection:', reason);
    shutdown('Unhandled promise rejection', 1);
  });
  proc.on('uncaughtException', (error) => {
    logger.error('[server] Uncaught exception:', error);
    shutdown('Uncaught exception', 1);
  });
}
