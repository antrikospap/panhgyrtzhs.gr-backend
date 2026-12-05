/**
 * Integration and unit tests for optional event images, Multer + Sharp upload processing,
 * Cloudflare R2 / storage backend config, cleanup on edit/delete, and /images/events static serving.
 * Run with: npm test
 */
import { sessionCookieForMockUser, startServer, apiClient } from './helpers.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';

const { events } = await import('../data/events.js');
const {
  ImageStorage,
  clearMemoryImageStore,
  createR2Config,
  deleteFromR2,
  getImageStorage,
  getMemoryImageStore,
  uploadToR2,
} = await import('../services/imageStorageService.js');

const backendRoot = fileURLToPath(new URL('..', import.meta.url));
const storageModule = new URL('../services/imageStorageService.js', import.meta.url).href;

const validEventWithoutImage = () => ({
  eventTitle: 'Πανηγύρι Χωρίς Εικόνα',
  date: '2027-09-20',
  time: '20:30',
  location: 'Κεντρική Πλατεία',
  region: 'Θεσσαλονίκη',
  price: 0,
  capacity: 150,
  category: 'TRADITIONAL',
  description: 'Εκδήλωση χωρίς αρχική εικόνα.',
});

async function makeTestImage({ width = 400, height = 250, format = 'png' } = {}) {
  const pipeline = sharp({
    create: { width, height, channels: 3, background: { r: 224, g: 90, b: 43 } },
  });
  return format === 'jpeg' ? pipeline.jpeg().toBuffer() : pipeline.png().toBuffer();
}

// Runs asynchronously on purpose: spawnSync would freeze this process (and the test server in it) for
// seconds, so the server drops idle keep-alive sockets and a later fetch fails with ECONNRESET.
function loadStorageModule(env, inline = `await import(${JSON.stringify(storageModule)});`) {
  const options = {
    cwd: backendRoot,
    env: {
      PATH: process.env.PATH,
      SYSTEMROOT: process.env.SYSTEMROOT,
      ...env,
    },
    encoding: 'utf8',
  };
  return new Promise((resolve) => {
    execFile(process.execPath, ['--input-type=module', '-e', inline], options, (error, stdout, stderr) => {
      resolve({ ok: !error, output: `${stdout}${stderr}` });
    });
  });
}

let server;
let api;
let provider5;
let provider7;
let user;

before(async () => {
  clearMemoryImageStore();
  server = await startServer();
  api = apiClient(server.baseUrl);
  provider5 = await sessionCookieForMockUser(5);
  provider7 = await sessionCookieForMockUser(7);
  user = await sessionCookieForMockUser(2);
});

after(() => server.close());

describe('optional imgEvent on event creation and editing', () => {
  it('allows creating an event without imgEvent and stores an empty string', async () => {
    const res = await api('/providers/5/events', {
      method: 'POST',
      cookie: provider5,
      body: validEventWithoutImage(),
    });
    assert.equal(res.status, 201);
    const { data } = await res.json();
    assert.equal(data.imgEvent, '');
    assert.equal(data.status, 'PENDING');
  });

  it('allows clearing imgEvent to "" on edit and cleans up the old uploaded image', async () => {
    const png = await makeTestImage();
    const form = new FormData();
    form.append('image', new Blob([png], { type: 'image/png' }), 'poster.png');

    const uploadRes = await fetch(`${server.baseUrl}/providers/5/event-images`, {
      method: 'POST',
      headers: { Cookie: provider5 },
      body: form,
    });
    assert.equal(uploadRes.status, 201);
    const { url, key } = (await uploadRes.json()).data;
    assert.ok(getMemoryImageStore().has(key));

    const createdRes = await api('/providers/5/events', {
      method: 'POST',
      cookie: provider5,
      body: { ...validEventWithoutImage(), imgEvent: url },
    });
    assert.equal(createdRes.status, 201);
    const created = (await createdRes.json()).data;

    const clearedRes = await api(`/providers/5/events/${created.eventID}`, {
      method: 'PUT',
      cookie: provider5,
      body: { imgEvent: '' },
    });
    assert.equal(clearedRes.status, 200);
    assert.equal((await clearedRes.json()).data.imgEvent, '');
    assert.equal(getMemoryImageStore().has(key), false, 'old uploaded image was removed on replacement');
  });
});

describe('POST /providers/:providerid/event-images', () => {
  it('defaults to memory storage under NODE_ENV=test', () => {
    assert.equal(getImageStorage(), ImageStorage.MEMORY);
  });

  it('validates, resizes, converts to WebP, attaches to a new event, and cleans up on event delete', async () => {
    const largeJpeg = await makeTestImage({ width: 2000, height: 1000, format: 'jpeg' });
    const form = new FormData();
    form.append('image', new Blob([largeJpeg], { type: 'image/jpeg' }), 'banner.jpg');

    const uploadRes = await fetch(`${server.baseUrl}/providers/5/event-images`, {
      method: 'POST',
      headers: { Cookie: provider5 },
      body: form,
    });
    assert.equal(uploadRes.status, 201);
    const { url, key } = (await uploadRes.json()).data;
    assert.match(url, /^https:\/\/media\.test\.panhgyrtzhs\.gr\/events\/[a-f0-9-]+\.webp$/);

    const stored = getMemoryImageStore().get(key);
    assert.ok(stored, 'image stored in memory backend');
    assert.equal(stored.contentType, 'image/webp');
    const meta = await sharp(stored.buffer).metadata();
    assert.equal(meta.format, 'webp');
    assert.equal(meta.width, 1600);
    assert.equal(meta.height, 800);

    const createRes = await api('/providers/5/events', {
      method: 'POST',
      cookie: provider5,
      body: { ...validEventWithoutImage(), imgEvent: url },
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()).data;
    assert.equal(created.imgEvent, url);

    const delRes = await api(`/providers/5/events/${created.eventID}`, {
      method: 'DELETE',
      cookie: provider5,
    });
    assert.equal(delRes.status, 200);
    assert.equal(getMemoryImageStore().has(key), false, 'uploaded image was removed on event delete');
  });

  it('never deletes seeded /images/events/ files on disk when an event referencing one is deleted', async () => {
    const seededFile = path.join(backendRoot, 'public', 'images', 'events', '101.jpg');
    assert.equal(existsSync(seededFile), true);

    const createRes = await api('/providers/5/events', {
      method: 'POST',
      cookie: provider5,
      body: { ...validEventWithoutImage(), imgEvent: '/images/events/101.jpg' },
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()).data;

    const delRes = await api(`/providers/5/events/${created.eventID}`, {
      method: 'DELETE',
      cookie: provider5,
    });
    assert.equal(delRes.status, 200);
    assert.equal(existsSync(seededFile), true, 'seeded 101.jpg remains untouched');
    assert.ok(!events.some((e) => e.eventID === created.eventID));
  });

  it('rejects missing file (400), wrong field name (400), SVG/spoofed image bytes (400), and >5 MB files (413)', async () => {
    // Missing file
    const emptyForm = new FormData();
    const missingRes = await fetch(`${server.baseUrl}/providers/5/event-images`, {
      method: 'POST',
      headers: { Cookie: provider5 },
      body: emptyForm,
    });
    assert.equal(missingRes.status, 400);
    assert.equal((await missingRes.json()).error, 'VALIDATION_ERROR');

    // Wrong field name
    const wrongFieldForm = new FormData();
    wrongFieldForm.append('photo', new Blob([await makeTestImage()], { type: 'image/png' }), 'a.png');
    const wrongFieldRes = await fetch(`${server.baseUrl}/providers/5/event-images`, {
      method: 'POST',
      headers: { Cookie: provider5 },
      body: wrongFieldForm,
    });
    assert.equal(wrongFieldRes.status, 400);
    assert.equal((await wrongFieldRes.json()).error, 'VALIDATION_ERROR');

    // SVG blocked
    const svgForm = new FormData();
    svgForm.append('image', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], { type: 'image/svg+xml' }), 'x.svg');
    const svgRes = await fetch(`${server.baseUrl}/providers/5/event-images`, {
      method: 'POST',
      headers: { Cookie: provider5 },
      body: svgForm,
    });
    assert.equal(svgRes.status, 400);
    assert.equal((await svgRes.json()).error, 'INVALID_IMAGE');

    // Spoofed MIME header with non-image bytes
    const spoofForm = new FormData();
    spoofForm.append('image', new Blob(['not actually a png'], { type: 'image/png' }), 'fake.png');
    const spoofRes = await fetch(`${server.baseUrl}/providers/5/event-images`, {
      method: 'POST',
      headers: { Cookie: provider5 },
      body: spoofForm,
    });
    assert.equal(spoofRes.status, 400);
    assert.equal((await spoofRes.json()).error, 'INVALID_IMAGE');

    // Oversized > 5 MB
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 1024, 0xff);
    const bigForm = new FormData();
    bigForm.append('image', new Blob([oversized], { type: 'image/jpeg' }), 'huge.jpg');
    const bigRes = await fetch(`${server.baseUrl}/providers/5/event-images`, {
      method: 'POST',
      headers: { Cookie: provider5 },
      body: bigForm,
    });
    assert.equal(bigRes.status, 413);
    assert.equal((await bigRes.json()).error, 'PAYLOAD_TOO_LARGE');
  });

  it('enforces auth, ownership, and method gates (401, 403, 405)', async () => {
    const form = () => {
      const f = new FormData();
      f.append('image', new Blob(['x'], { type: 'image/png' }), 'a.png');
      return f;
    };

    assert.equal(
      (await fetch(`${server.baseUrl}/providers/5/event-images`, { method: 'POST', body: form() })).status,
      401,
    );
    assert.equal(
      (await fetch(`${server.baseUrl}/providers/5/event-images`, { method: 'POST', headers: { Cookie: user }, body: form() })).status,
      403,
    );
    assert.equal(
      (await fetch(`${server.baseUrl}/providers/5/event-images`, { method: 'POST', headers: { Cookie: provider7 }, body: form() })).status,
      403,
    );

    const getRes = await api('/providers/5/event-images', { method: 'GET', cookie: provider5 });
    assert.equal(getRes.status, 405);
    assert.equal(getRes.headers.get('allow'), 'POST');
  });
});

describe('Cloudflare R2 S3 adapter & startup configuration', () => {
  it('uploadToR2 and deleteFromR2 send PutObjectCommand / DeleteObjectCommand with expected parameters', async () => {
    const sent = [];
    const mockClient = { send: async (cmd) => sent.push(cmd) };
    const cfg = { client: mockClient, bucket: 'panhgyrtzhs-events', publicUrl: 'https://media.panhgyrtzhs.gr' };
    const buf = Buffer.from('webp-bytes');

    const uploaded = await uploadToR2(cfg, buf, 'fixed-id');
    assert.deepEqual(uploaded, {
      url: 'https://media.panhgyrtzhs.gr/events/fixed-id.webp',
      key: 'events/fixed-id.webp',
    });
    assert.ok(sent[0] instanceof PutObjectCommand);
    assert.equal(sent[0].input.Bucket, 'panhgyrtzhs-events');
    assert.equal(sent[0].input.Key, 'events/fixed-id.webp');
    assert.equal(sent[0].input.ContentType, 'image/webp');
    assert.equal(sent[0].input.CacheControl, 'public, max-age=31536000, immutable');

    assert.equal(await deleteFromR2(cfg, uploaded.url), true);
    assert.ok(sent[1] instanceof DeleteObjectCommand);
    assert.equal(sent[1].input.Key, 'events/fixed-id.webp');

    // External URLs are ignored
    assert.equal(await deleteFromR2(cfg, 'https://other.example.com/photo.jpg'), false);
    assert.equal(sent.length, 2);
  });

  it('createR2Config validates required vars, rejects placeholders, and strips trailing slashes', () => {
    assert.throws(() => createR2Config({}), /IMAGE_STORAGE=r2 requires/);
    assert.throws(
      () =>
        createR2Config({
          R2_ACCOUNT_ID: 'your-cloudflare-account-id',
          R2_ACCESS_KEY_ID: 'key',
          R2_SECRET_ACCESS_KEY: 'secret',
          R2_BUCKET: 'bucket',
          R2_PUBLIC_URL: 'https://media.panhgyrtzhs.gr',
        }),
      /placeholder/,
    );
    assert.throws(
      () =>
        createR2Config({
          NODE_ENV: 'production',
          R2_ACCOUNT_ID: 'abc123',
          R2_ACCESS_KEY_ID: 'key',
          R2_SECRET_ACCESS_KEY: 'secret',
          R2_BUCKET: 'bucket',
          R2_PUBLIC_URL: 'http://media.panhgyrtzhs.gr',
        }),
      /https:\/\//,
    );

    const cfg = createR2Config({
      NODE_ENV: 'production',
      R2_ACCOUNT_ID: 'abc123',
      R2_ACCESS_KEY_ID: 'key',
      R2_SECRET_ACCESS_KEY: 'secret',
      R2_BUCKET: 'panhgyrtzhs-events',
      R2_PUBLIC_URL: 'https://media.panhgyrtzhs.gr/',
    });
    assert.equal(cfg.bucket, 'panhgyrtzhs-events');
    assert.equal(cfg.publicUrl, 'https://media.panhgyrtzhs.gr');
  });

  it('refuses ephemeral storage or placeholder R2 config in production, and disables safely when unset', async () => {
    for (const mode of ['local', 'memory']) {
      const { ok, output } = await loadStorageModule({ NODE_ENV: 'production', IMAGE_STORAGE: mode });
      assert.equal(ok, false);
      assert.match(output, /not allowed in production/);
    }

    const badMode = await loadStorageModule({ NODE_ENV: 'test', IMAGE_STORAGE: 'ftp' });
    assert.equal(badMode.ok, false);
    assert.match(badMode.output, /IMAGE_STORAGE must be one of/);

    const r2Placeholder = await loadStorageModule({
      NODE_ENV: 'production',
      IMAGE_STORAGE: 'r2',
      R2_ACCOUNT_ID: 'your-cloudflare-account-id',
      R2_ACCESS_KEY_ID: 'k',
      R2_SECRET_ACCESS_KEY: 's',
      R2_BUCKET: 'b',
      R2_PUBLIC_URL: 'https://media.panhgyrtzhs.gr',
    });
    assert.equal(r2Placeholder.ok, false);
    assert.match(r2Placeholder.output, /placeholder/);

    const r2Valid = await loadStorageModule({
      NODE_ENV: 'production',
      IMAGE_STORAGE: 'r2',
      R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
      R2_ACCESS_KEY_ID: 'real-access-key',
      R2_SECRET_ACCESS_KEY: 'real-secret-key',
      R2_BUCKET: 'panhgyrtzhs-events',
      R2_PUBLIC_URL: 'https://media.panhgyrtzhs.gr',
    });
    assert.equal(r2Valid.ok, true, r2Valid.output);

    const disabledCheck = await loadStorageModule(
      { NODE_ENV: 'production' },
      `const m = await import(${JSON.stringify(storageModule)});
       if (m.getImageStorage() !== 'disabled') process.exit(2);
       try { await m.uploadEventImage(Buffer.from('x')); process.exit(3); }
       catch (e) { if (e.statusCode !== 503 || e.code !== 'IMAGE_UPLOAD_UNAVAILABLE') process.exit(4); }`,
    );
    assert.equal(disabledCheck.ok, true, disabledCheck.output);
  });
});

describe('static /images/events HTTP serving (app.js)', () => {
  it('serves seeded event images with Cross-Origin-Resource-Policy: cross-origin', async () => {
    const res = await fetch(`${server.baseUrl}/images/events/101.jpg`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^image\/jpeg/);
    assert.equal(res.headers.get('cross-origin-resource-policy'), 'cross-origin');
  });

  it('returns 404 NOT_FOUND for missing images and denied dotfiles', async () => {
    for (const file of ['does-not-exist.jpg', '.gitkeep']) {
      const res = await fetch(`${server.baseUrl}/images/events/${file}`);
      assert.equal(res.status, 404, file);
      assert.equal((await res.json()).error, 'NOT_FOUND');
    }
  });
});
