/**
 * Tests for M8: graceful shutdown and process-level error handlers (utils/lifecycle.js).
 * Unit tests use a fake server and exit function; the end-to-end cases run a real HTTP server in a
 * child process (signals cannot be sent reliably on Windows, so shutdown is triggered the same way
 * the SIGTERM handler does it, and real crashes are used for the error handlers).
 * Run with: npm test
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { createGracefulShutdown, registerProcessHandlers } from '../utils/lifecycle.js';

const silentLogger = { info() {}, error() {} };

/** A fake http.Server whose close() completes when `finish` is called. */
function fakeServer({ autoClose = true, closeError = null } = {}) {
  const server = { closed: false, idleClosed: false, pendingClose: null };
  server.close = (callback) => {
    server.pendingClose = () => {
      server.closed = true;
      callback(closeError);
    };
    if (autoClose) server.pendingClose();
  };
  server.closeIdleConnections = () => {
    server.idleClosed = true;
  };
  return server;
}

describe('createGracefulShutdown', () => {
  it('runs cleanup, closes the server (incl. idle keep-alive connections) and exits 0', () => {
    const server = fakeServer();
    const exits = [];
    let cleaned = false;
    const shutdown = createGracefulShutdown({ server, cleanup: [() => { cleaned = true; }], exit: (c) => exits.push(c), logger: silentLogger });

    shutdown('SIGTERM received');
    assert.equal(cleaned, true);
    assert.equal(server.closed, true);
    assert.equal(server.idleClosed, true);
    assert.deepEqual(exits, [0]);
  });

  it('uses the given exit code (1 after a crash)', () => {
    const exits = [];
    createGracefulShutdown({ server: fakeServer(), exit: (c) => exits.push(c), logger: silentLogger })('Uncaught exception', 1);
    assert.deepEqual(exits, [1]);
  });

  it('ignores repeated calls (e.g. a second Ctrl+C)', () => {
    const server = fakeServer();
    let closeCalls = 0;
    const originalClose = server.close;
    server.close = (cb) => { closeCalls += 1; originalClose(cb); };
    const exits = [];
    const shutdown = createGracefulShutdown({ server, exit: (c) => exits.push(c), logger: silentLogger });
    shutdown('SIGINT received');
    shutdown('SIGINT received');
    assert.equal(closeCalls, 1);
    assert.deepEqual(exits, [0]);
  });

  it('forces exit 1 if requests do not finish in time', async () => {
    const server = fakeServer({ autoClose: false });
    const exits = [];
    createGracefulShutdown({ server, timeoutMs: 30, exit: (c) => exits.push(c), logger: silentLogger })('SIGTERM received');
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.deepEqual(exits, [1]);
  });

  it('exits 1 when closing the server fails, and keeps going if a cleanup step throws', () => {
    const exits = [];
    const shutdown = createGracefulShutdown({
      server: fakeServer({ closeError: new Error('close failed') }),
      cleanup: [() => { throw new Error('cleanup failed'); }],
      exit: (c) => exits.push(c),
      logger: silentLogger,
    });
    shutdown('SIGTERM received');
    assert.deepEqual(exits, [1]);
  });
});

describe('registerProcessHandlers', () => {
  it('maps signals to exit 0 and errors to exit 1, logging the error', () => {
    const calls = [];
    const logged = [];
    const proc = new EventEmitter();
    registerProcessHandlers((reason, code = 0) => calls.push([reason, code]), { proc, logger: { error: (...a) => logged.push(a) } });

    proc.emit('SIGTERM');
    proc.emit('SIGINT');
    proc.emit('unhandledRejection', new Error('rejected'));
    proc.emit('uncaughtException', new Error('thrown'));

    assert.deepEqual(calls, [
      ['SIGTERM received', 0],
      ['SIGINT received', 0],
      ['Unhandled promise rejection', 1],
      ['Uncaught exception', 1],
    ]);
    assert.equal(logged.length, 2);
  });
});

describe('end to end (real HTTP server in a child process)', () => {
  const lifecycleUrl = new URL('../utils/lifecycle.js', import.meta.url).href;
  const projectRoot = fileURLToPath(new URL('..', import.meta.url));

  /**
   * Starts a server with a slow /slow route and the real handlers, then runs `trigger` (JS source)
   * once a request is in flight. Resolves with { code, stdout, stderr, response }.
   */
  function runServer(trigger) {
    const code = `
      import http from 'node:http';
      const { createGracefulShutdown, registerProcessHandlers } = await import(${JSON.stringify(lifecycleUrl)});
      const server = http.createServer((req, res) => setTimeout(() => res.end('finished'), 300));
      server.listen(0, () => {
        const shutdown = createGracefulShutdown({ server, timeoutMs: 5000 });
        registerProcessHandlers(shutdown);
        console.log('PORT=' + server.address().port);
        globalThis.trigger = () => { ${trigger} };
      });
      process.stdin.on('data', () => globalThis.trigger());
    `;
    return new Promise((resolve) => {
      const child = spawn(process.execPath, ['--input-type=module', '-e', code], { cwd: projectRoot });
      let stdout = '';
      let stderr = '';
      let response = null;
      child.stderr.on('data', (d) => { stderr += d; });
      child.stdout.on('data', async (d) => {
        stdout += d;
        const match = stdout.match(/PORT=(\d+)/);
        if (match && response === null) {
          response = 'pending';
          const inFlight = fetch(`http://localhost:${match[1]}/slow`).then((r) => r.text()).catch((e) => `ERROR: ${e.message}`);
          await new Promise((r) => setTimeout(r, 50)); // the request is now in flight
          child.stdin.write('go\n');
          response = await inFlight;
        }
      });
      child.on('exit', (exitCode) => {
        const finish = () => resolve({ code: exitCode, stdout, stderr, response });
        if (response === 'pending') setTimeout(finish, 100); else finish();
      });
    });
  }

  it('graceful shutdown lets an in-flight request finish, then exits 0', async () => {
    const result = await runServer(`process.emit('SIGTERM')`);
    assert.equal(result.response, 'finished', 'in-flight request completed');
    assert.equal(result.code, 0);
    assert.match(result.stdout, /SIGTERM received: shutting down gracefully/);
    assert.match(result.stdout, /HTTP server closed/);
  });

  it('an unhandled promise rejection is logged and exits 1 after draining', async () => {
    const result = await runServer(`Promise.reject(new Error('boom-rejection'))`);
    assert.equal(result.code, 1);
    assert.equal(result.response, 'finished');
    assert.match(result.stderr, /Unhandled promise rejection: Error: boom-rejection/);
  });

  it('an uncaught exception is logged and exits 1 after draining', async () => {
    const result = await runServer(`setTimeout(() => { throw new Error('boom-exception'); })`);
    assert.equal(result.code, 1);
    assert.equal(result.response, 'finished');
    assert.match(result.stderr, /Uncaught exception: Error: boom-exception/);
  });
});
