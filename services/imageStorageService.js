/**
 * Event image processing and storage service.
 *
 * The backend is chosen explicitly with IMAGE_STORAGE:
 *
 *   r2       - upload optimized WebP images to Cloudflare R2 (S3-compatible API).
 *              Requires R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET and R2_PUBLIC_URL.
 *              Recommended for production (Render's container disk is ephemeral).
 *   local    - save optimized WebP files under public/images/events/upload-<uuid>.webp.
 *              Default when NODE_ENV=development; REFUSED in production.
 *   memory   - keep uploaded buffers in an in-memory map (read by tests).
 *              Default when NODE_ENV=test; REFUSED in production.
 *   disabled - refuse new uploads (503 IMAGE_UPLOAD_UNAVAILABLE).
 *              Default in every other case, including production when IMAGE_STORAGE is unset.
 */

import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { EventImageRules } from '../config/constants.js';
import { AppError } from '../middleware/errorHandler.js';

/** Allowed IMAGE_STORAGE values. */
export const ImageStorage = Object.freeze({
  R2: 'r2',
  LOCAL: 'local',
  MEMORY: 'memory',
  DISABLED: 'disabled',
});

const EPHEMERAL_STORAGES = Object.freeze([ImageStorage.LOCAL, ImageStorage.MEMORY]);
const REQUIRED_R2_VARS = Object.freeze([
  'R2_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_BUCKET',
  'R2_PUBLIC_URL',
]);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_EVENTS_DIR = path.join(__dirname, '..', 'public', 'images', 'events');
const MANAGED_LOCAL_IMAGE_RE = /^\/images\/events\/upload-[a-f0-9-]+\.webp$/i;
const MEMORY_PUBLIC_URL = 'https://media.test.panhgyrtzhs.gr';
const MEMORY_STORE_LIMIT = 100;

/**
 * Checks whether an env value still holds an example placeholder (e.g. "your-cloudflare-account-id").
 * @param {string} value
 * @returns {boolean}
 */
function isPlaceholderValue(value) {
  const trimmed = value.trim();
  return /^your-/i.test(trimmed) || trimmed.includes('<') || trimmed.includes('>');
}

/**
 * Resolves the active storage backend from IMAGE_STORAGE / NODE_ENV.
 * @returns {string} one of ImageStorage
 * @throws {Error} for unknown values or ephemeral modes in production
 */
function resolveStorage() {
  const nodeEnv = process.env.NODE_ENV;
  const configured = process.env.IMAGE_STORAGE?.trim().toLowerCase();
  const defaults = { development: ImageStorage.LOCAL, test: ImageStorage.MEMORY };
  const resolved = configured || defaults[nodeEnv] || ImageStorage.DISABLED;

  if (!Object.values(ImageStorage).includes(resolved)) {
    throw new Error(`IMAGE_STORAGE must be one of ${Object.values(ImageStorage).join(', ')}; got "${configured}".`);
  }
  if (nodeEnv === 'production' && EPHEMERAL_STORAGES.includes(resolved)) {
    throw new Error(
      `IMAGE_STORAGE="${resolved}" is not allowed in production: container storage is ephemeral. Configure IMAGE_STORAGE=r2 instead.`,
    );
  }
  return resolved;
}

/**
 * Validates R2 environment variables and builds an S3-compatible Cloudflare R2 client.
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @returns {{client: S3Client, bucket: string, publicUrl: string}}
 */
export function createR2Config(env = process.env) {
  const missing = REQUIRED_R2_VARS.filter((key) => !env[key]?.trim());
  if (missing.length > 0) {
    throw new Error(`IMAGE_STORAGE=r2 requires these environment variables: ${missing.join(', ')}.`);
  }

  const placeholders = REQUIRED_R2_VARS.filter((key) => isPlaceholderValue(env[key]));
  if (placeholders.length > 0) {
    throw new Error(`IMAGE_STORAGE=r2 cannot use placeholder values for: ${placeholders.join(', ')}.`);
  }

  const rawPublicUrl = env.R2_PUBLIC_URL.trim();
  let parsedUrl;
  try {
    parsedUrl = new URL(rawPublicUrl);
  } catch {
    throw new Error(`R2_PUBLIC_URL must be a valid URL; got "${rawPublicUrl}".`);
  }
  if (parsedUrl.protocol !== 'https:' && (env.NODE_ENV === 'production' || parsedUrl.protocol !== 'http:')) {
    throw new Error(`R2_PUBLIC_URL must use https://${env.NODE_ENV === 'production' ? ' in production' : ' or http://'}.`);
  }
  if (parsedUrl.search || parsedUrl.hash || parsedUrl.username || parsedUrl.password) {
    throw new Error(`R2_PUBLIC_URL must be a plain base URL without query, fragment or credentials: "${rawPublicUrl}".`);
  }

  const accountId = env.R2_ACCOUNT_ID.trim();
  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID.trim(),
      secretAccessKey: env.R2_SECRET_ACCESS_KEY.trim(),
    },
  });

  return {
    client,
    bucket: env.R2_BUCKET.trim(),
    publicUrl: parsedUrl.href.replace(/\/$/, ''),
  };
}

const storage = resolveStorage();
const r2 = storage === ImageStorage.R2 ? createR2Config() : null;

if (storage === ImageStorage.DISABLED) {
  const reason = process.env.IMAGE_STORAGE?.trim()
    ? 'IMAGE_STORAGE=disabled'
    : 'IMAGE_STORAGE is not set and NODE_ENV is not "development" or "test"';
  console.warn(`[images] Event image uploads are disabled (${reason}). Set IMAGE_STORAGE=r2 and the R2_* variables to enable persistent uploads.`);
}

/** @type {Map<string, {key: string, url: string, buffer: Buffer, contentType: string}>} */
const memoryStore = new Map();

/**
 * Validates raw uploaded bytes using Sharp (never trusting the file extension or MIME header alone),
 * auto-rotates via EXIF orientation, resizes to banner dimensions, strips EXIF/GPS metadata, and
 * converts to WebP.
 * @param {Buffer} rawBuffer
 * @returns {Promise<{buffer: Buffer, contentType: string, extension: string}>}
 * @throws {AppError} 400 INVALID_IMAGE
 */
export async function processEventImage(rawBuffer) {
  if (!Buffer.isBuffer(rawBuffer) || rawBuffer.length === 0) {
    throw new AppError('An image file is required.', 400, 'INVALID_IMAGE');
  }

  let metadata;
  try {
    metadata = await sharp(rawBuffer, { failOn: 'error', limitInputPixels: 268402689 }).metadata();
  } catch {
    throw new AppError('The uploaded file is not a valid image.', 400, 'INVALID_IMAGE');
  }

  if (!EventImageRules.ALLOWED_SHARP_FORMATS.includes(metadata.format)) {
    throw new AppError('Only JPEG, PNG, and WebP images are supported.', 400, 'INVALID_IMAGE');
  }

  try {
    const buffer = await sharp(rawBuffer, { failOn: 'error', limitInputPixels: 268402689 })
      .rotate()
      .resize({
        width: EventImageRules.MAX_WIDTH,
        height: EventImageRules.MAX_HEIGHT,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: EventImageRules.WEBP_QUALITY })
      .toBuffer();

    return { buffer, contentType: 'image/webp', extension: 'webp' };
  } catch {
    throw new AppError('The uploaded image could not be processed.', 400, 'INVALID_IMAGE');
  }
}

/**
 * Uploads an already-processed WebP buffer to Cloudflare R2.
 * @param {{client: S3Client, bucket: string, publicUrl: string}} config
 * @param {Buffer} processedBuffer
 * @param {string} [id]
 * @returns {Promise<{url: string, key: string}>}
 */
export async function uploadToR2({ client, bucket, publicUrl }, processedBuffer, id = randomUUID()) {
  const key = `events/${id}.webp`;
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: processedBuffer,
      ContentType: 'image/webp',
      CacheControl: 'public, max-age=31536000, immutable',
    }),
  );
  return { url: `${publicUrl}/${key}`, key };
}

/**
 * Deletes an R2 object only when its URL points to a managed key under `${publicUrl}/events/`.
 * @param {{client: S3Client, bucket: string, publicUrl: string}} config
 * @param {string} imageUrl
 * @returns {Promise<boolean>}
 */
export async function deleteFromR2({ client, bucket, publicUrl }, imageUrl) {
  const prefix = `${publicUrl}/events/`;
  if (typeof imageUrl !== 'string' || !imageUrl.startsWith(prefix)) return false;

  const key = imageUrl.slice(publicUrl.length + 1);
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  return true;
}

/**
 * Processes and stores a new event image in the configured storage backend.
 * @param {Buffer} rawBuffer
 * @returns {Promise<{url: string, key: string}>}
 */
export async function uploadEventImage(rawBuffer) {
  if (storage === ImageStorage.DISABLED) {
    throw new AppError('Image uploads are not enabled on this server.', 503, 'IMAGE_UPLOAD_UNAVAILABLE');
  }

  const { buffer } = await processEventImage(rawBuffer);

  if (storage === ImageStorage.R2) {
    try {
      return await uploadToR2(r2, buffer);
    } catch (err) {
      console.error(`[images] R2 upload failed: ${err.message}`);
      throw new AppError('Failed to upload image. Please try again later.', 502, 'IMAGE_UPLOAD_FAILED');
    }
  }

  if (storage === ImageStorage.LOCAL) {
    const filename = `upload-${randomUUID()}.webp`;
    await mkdir(LOCAL_EVENTS_DIR, { recursive: true });
    await writeFile(path.join(LOCAL_EVENTS_DIR, filename), buffer);
    return { url: `/images/events/${filename}`, key: filename };
  }

  const key = `events/${randomUUID()}.webp`;
  const url = `${MEMORY_PUBLIC_URL}/${key}`;
  memoryStore.set(key, { key, url, buffer, contentType: 'image/webp' });
  if (memoryStore.size > MEMORY_STORE_LIMIT) {
    const oldestKey = memoryStore.keys().next().value;
    memoryStore.delete(oldestKey);
  }
  return { url, key };
}

/**
 * Deletes a previously uploaded event image when an event is deleted or its image is replaced.
 * Seeded images (e.g. /images/events/101.jpg) and external URLs are never deleted. Never throws.
 * @param {string} imageUrl
 * @returns {Promise<void>}
 */
export async function deleteEventImage(imageUrl) {
  if (typeof imageUrl !== 'string' || !imageUrl) return;

  try {
    if (storage === ImageStorage.R2) {
      await deleteFromR2(r2, imageUrl);
      return;
    }

    if (storage === ImageStorage.LOCAL) {
      if (!MANAGED_LOCAL_IMAGE_RE.test(imageUrl)) return;
      const filename = path.basename(imageUrl);
      try {
        await unlink(path.join(LOCAL_EVENTS_DIR, filename));
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
      return;
    }

    if (storage === ImageStorage.MEMORY) {
      const prefix = `${MEMORY_PUBLIC_URL}/events/`;
      if (imageUrl.startsWith(prefix)) {
        memoryStore.delete(imageUrl.slice(MEMORY_PUBLIC_URL.length + 1));
      }
    }
  } catch (err) {
    console.error(`[images] Cleanup failed for ${imageUrl}: ${err.message}`);
  }
}

/** The active storage backend (one of ImageStorage). */
export function getImageStorage() {
  return storage;
}

/** Test helper: returns a map view of images uploaded under IMAGE_STORAGE=memory. */
export function getMemoryImageStore() {
  return new Map(memoryStore);
}

/** Test helper: clears the in-memory uploaded image store. */
export function clearMemoryImageStore() {
  memoryStore.clear();
}
