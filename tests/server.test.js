/**
 * Unit and integration tests for server.js entry-point wiring:
 *   - runAuthCleanup and runReservationCleanup logging and error isolation
 *   - startAppServer HTTP listening, periodic interval scheduling, and graceful shutdown cleanup
 *   - isMainModule entry-point detection
 *   - Real child-process boot via `node server.js` (dotenv/config + listen + HTTP response)
 * Run with: npm test
 */
import './helpers.js';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { isMainModule, runAuthCleanup, runReservationCleanup, startAppServer } = await import('../server.js');

const backendRoot = fileURLToPath(new URL('..', import.meta.url));
const serverFilePath = fileURLToPath(new URL('../server.js', import.meta.url));

function createSpyLogger() {
  const logs = [];
  const infos = [];
  const errors = [];
  return {
    logs,
    infos,
    errors,
    logger: {
      log: (...args) => logs.push(args.join(' ')),
      info: (...args) => infos.push(args.join(' ')),
      error: (...args) => errors.push(args),
    },
  };
}

describe('runAuthCleanup', () => {
  it('logs deleted counts when unverified accounts or expired tokens/sessions are purged', async () => {
    const spy = createSpyLogger();
    await runAuthCleanup({
      purgeUnverified: async () => 3,
      purgeExpired: async () => ({ verifications: 2, sessions: 1 }),
      logger: spy.logger,
    });

    assert.equal(spy.errors.length, 0);
    assert.equal(spy.infos.length, 2);
    assert.match(spy.infos[0], /Deleted 3 unverified account/);
    assert.match(spy.infos[1], /Deleted 2 expired token\(s\) and 1 expired session\(s\)/);
  });

  it('logs nothing when all purge counts are 0', async () => {
    const spy = createSpyLogger();
    await runAuthCleanup({
      purgeUnverified: async () => 0,
      purgeExpired: async () => ({ verifications: 0, sessions: 0 }),
      logger: spy.logger,
    });

    assert.equal(spy.infos.length, 0);
    assert.equal(spy.errors.length, 0);
  });

  it('isolates errors so a failure in one cleanup step never blocks the other', async () => {
    const spy = createSpyLogger();
    let expiredCalled = false;

    await runAuthCleanup({
      purgeUnverified: async () => {
        throw new Error('unverified failure');
      },
      purgeExpired: async () => {
        expiredCalled = true;
        return { verifications: 1, sessions: 0 };
      },
      logger: spy.logger,
    });

    assert.equal(expiredCalled, true);
    assert.equal(spy.errors.length, 1);
    assert.match(spy.errors[0][0], /Unverified-account cleanup failed/);
    assert.equal(spy.infos.length, 1);

    const spy2 = createSpyLogger();
    await runAuthCleanup({
      purgeUnverified: async () => 0,
      purgeExpired: async () => {
        throw new Error('expired failure');
      },
      logger: spy2.logger,
    });

    assert.equal(spy2.errors.length, 1);
    assert.match(spy2.errors[0][0], /Expired token\/session cleanup failed/);
  });
});

describe('runReservationCleanup', () => {
  it('logs deleted count when lapsed reservations are purged and stays quiet on 0', () => {
    const spy = createSpyLogger();
    runReservationCleanup({ purgeExpired: () => 4, logger: spy.logger });
    assert.equal(spy.infos.length, 1);
    assert.match(spy.infos[0], /Deleted 4 lapsed reservation/);

    const quietSpy = createSpyLogger();
    runReservationCleanup({ purgeExpired: () => 0, logger: quietSpy.logger });
    assert.equal(quietSpy.infos.length, 0);
    assert.equal(quietSpy.errors.length, 0);
  });

  it('catches and logs errors without throwing', () => {
    const spy = createSpyLogger();
    runReservationCleanup({
      purgeExpired: () => {
        throw new Error('reservation purge boom');
      },
      logger: spy.logger,
    });

    assert.equal(spy.errors.length, 1);
    assert.match(spy.errors[0][0], /Lapsed-reservation cleanup failed/);
  });
});

describe('startAppServer wiring', () => {
  it('listens on HTTP, runs cleanup immediately and periodically, and clears intervals on SIGTERM', async () => {
    const spy = createSpyLogger();
    const proc = new EventEmitter();
    const exits = [];
    let authCalls = 0;
    let reservationCalls = 0;

    const { server } = startAppServer({
      port: 0,
      authCleanup: () => { authCalls += 1; },
      reservationCleanup: () => { reservationCalls += 1; },
      authIntervalMs: 25,
      reservationIntervalMs: 25,
      proc,
      exit: (code) => exits.push(code),
      logger: spy.logger,
    });

    try {
      await new Promise((resolve) => server.once('listening', resolve));
      const port = server.address().port;

      assert.ok(spy.logs.some((line) => line.includes(`http://localhost:${port}`)));
      assert.ok(spy.logs.some((line) => line.includes(`http://localhost:${port}/api-docs`)));

      const res = await fetch(`http://localhost:${port}/best-events`);
      assert.equal(res.status, 200);
      assert.equal((await res.json()).success, true);

      assert.ok(authCalls >= 1);
      assert.ok(reservationCalls >= 1);
      await new Promise((resolve) => setTimeout(resolve, 75));
      assert.ok(authCalls >= 2, 'auth cleanup fired on interval');
      assert.ok(reservationCalls >= 2, 'reservation cleanup fired on interval');

      proc.emit('SIGTERM');
      await new Promise((resolve) => setTimeout(resolve, 50));

      assert.deepEqual(exits, [0]);
      const authAtShutdown = authCalls;
      const reservationAtShutdown = reservationCalls;
      await new Promise((resolve) => setTimeout(resolve, 70));
      assert.equal(authCalls, authAtShutdown, 'auth interval was cleared on shutdown');
      assert.equal(reservationCalls, reservationAtShutdown, 'reservation interval was cleared on shutdown');
    } finally {
      if (server.listening) {
        await new Promise((resolve) => server.close(resolve));
      }
    }
  });

  it('supports registerHandlers: false and detects entry-point module paths via isMainModule', async () => {
    const spy = createSpyLogger();
    const proc = new EventEmitter();
    const exits = [];

    const { server, shutdown } = startAppServer({
      port: 0,
      authCleanup: () => {},
      reservationCleanup: () => {},
      proc,
      exit: (code) => exits.push(code),
      logger: spy.logger,
      registerHandlers: false,
    });

    await new Promise((resolve) => server.once('listening', resolve));
    assert.equal(proc.listenerCount('SIGTERM'), 0);

    shutdown('manual test', 0);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(exits, [0]);

    assert.equal(isMainModule(serverFilePath), true);
    assert.equal(isMainModule(path.join(backendRoot, 'app.js')), false);
    assert.equal(isMainModule(undefined), false);
  });
});

describe('server.js entry point (child process)', () => {
  it('boots via `node server.js`, logs listening + Swagger URLs, and serves HTTP requests', async () => {
    const child = spawn(process.execPath, ['server.js'], {
      cwd: backendRoot,
      env: {
        PATH: process.env.PATH,
        SYSTEMROOT: process.env.SYSTEMROOT,
        NODE_ENV: 'test',
        PORT: '0',
        BETTER_AUTH_SECRET: 'x'.repeat(40),
        TRUSTED_ORIGINS: 'http://localhost:5173',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let safetyTimer;

    try {
      const port = await new Promise((resolve, reject) => {
        safetyTimer = setTimeout(() => {
          reject(new Error(`Timed out waiting for server.js startup. stdout=${stdout} stderr=${stderr}`));
        }, 10_000);

        child.stdout.on('data', (chunk) => {
          stdout += chunk.toString();
          const match = stdout.match(/listening on http:\/\/localhost:(\d+)/);
          const swaggerMatch = stdout.match(/Swagger UI available at http:\/\/localhost:(\d+)\/api-docs/);
          if (match && swaggerMatch) {
            clearTimeout(safetyTimer);
            resolve(Number(match[1]));
          }
        });
        child.stderr.on('data', (chunk) => {
          stderr += chunk.toString();
        });
        child.once('exit', (code) => {
          clearTimeout(safetyTimer);
          reject(new Error(`server.js exited early with code ${code}. stdout=${stdout} stderr=${stderr}`));
        });
      });

      const res = await fetch(`http://localhost:${port}/best-events`);
      assert.equal(res.status, 200);
      assert.equal((await res.json()).success, true);
    } finally {
      clearTimeout(safetyTimer);
      if (!child.killed) {
        child.kill();
      }
      await new Promise((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) return resolve();
        child.once('exit', resolve);
        setTimeout(resolve, 1000).unref();
      });
    }
  });
});
