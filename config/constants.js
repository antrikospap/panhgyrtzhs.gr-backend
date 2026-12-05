/**
 * Shared constant enums, matching the enums defined in docs/swagger.json.
 */

export const ApprovalStatus = Object.freeze({
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
});

export const UserRole = Object.freeze({
  USER: 'USER',
  PROVIDER: 'PROVIDER',
  ADMIN: 'ADMIN',
});

/** Event categories (EventCategory in docs/swagger.json). */
export const EventCategory = Object.freeze({
  MUSIC: 'MUSIC',
  FOOD: 'FOOD',
  TRADITIONAL: 'TRADITIONAL',
  CULTURAL: 'CULTURAL',
  OTHER: 'OTHER',
});

/** Limits for the public event search (GET /events). */
export const EventSearchRules = Object.freeze({
  LOCATION_MAX_LENGTH: 100,
});

/** Limits for the EventInput fields when an event is created or edited. */
export const EventRules = Object.freeze({
  TITLE_MAX_LENGTH: 150,
  LOCATION_MAX_LENGTH: 150,
  REGION_MAX_LENGTH: 100,
  DESCRIPTION_MAX_LENGTH: 2000,
});

/** Limits for uploaded event banner images (POST /providers/{providerid}/event-images). */
export const EventImageRules = Object.freeze({
  MAX_FILE_SIZE_BYTES: 5 * 1024 * 1024, // 5 MB
  MAX_WIDTH: 1600,
  MAX_HEIGHT: 1200,
  WEBP_QUALITY: 82,
  ALLOWED_MIME_TYPES: Object.freeze(['image/jpeg', 'image/png', 'image/webp']),
  ALLOWED_SHARP_FORMATS: Object.freeze(['jpeg', 'png', 'webp']),
});

/**
 * Reservations are temporary seat holds that must be paid (POST .../payment) to become tickets.
 *   MAX_TICKETS_PER_USER - tickets one user may reserve or buy for one event (one reservation or
 *                          payment per user per event, so this caps each request).
 *   RESERVATION_TTL_MS   - an unpaid reservation lapses this long after it is made, or when the event
 *                          starts if that is sooner; a lapsed one frees its seats.
 *   PURGE_INTERVAL_MS    - how often server.js deletes lapsed reservations.
 */
export const ReservationRules = Object.freeze({
  MAX_TICKETS_PER_USER: 10,
  RESERVATION_TTL_MS: 48 * 60 * 60 * 1000,
  PURGE_INTERVAL_MS: 15 * 60 * 1000,
});

/** Provider subscription plan (one plan, billed monthly). */
export const SubscriptionRules = Object.freeze({
  PRICE_PER_MONTH: 9.99,
});

export const PaymentMethod = Object.freeze({
  CARD: 'CARD',
  PAYPAL: 'PAYPAL',
  BANK_TRANSFER: 'BANK_TRANSFER',
});

export const MyEventStatus = Object.freeze({
  PURCHASED: 'PURCHASED',
  RESERVED: 'RESERVED',
  INTERESTED: 'INTERESTED',
});

/**
 * Limits for provider registration requests (POST /providersignup and the admin review).
 */
export const ProviderRegistrationRules = Object.freeze({
  FULL_NAME_MAX_LENGTH: 100,
  ORGANIZATION_MAX_LENGTH: 200,
  AREA_MAX_LENGTH: 100,
  ADMIN_NOTE_MAX_LENGTH: 1000,
  /** verificationFiles: 1 to this many https:// document links. */
  MAX_VERIFICATION_FILES: 5,
  URL_MAX_LENGTH: 2048,
});

/**
 * Limits for event deletion requests (provider reason and admin note).
 */
export const DeletionRequestRules = Object.freeze({
  REASON_MAX_LENGTH: 1000,
  ADMIN_NOTE_MAX_LENGTH: 1000,
});

/**
 * Credential rules shared by request validation (utils/validators.js) and the
 * Better Auth configuration (config/auth.js), so both always enforce the same limits.
 * USERNAME_PATTERN matches Better Auth's username plugin default (letters, digits, "_" and ".").
 */
export const AuthRules = Object.freeze({
  USERNAME_MIN_LENGTH: 3,
  USERNAME_MAX_LENGTH: 30,
  USERNAME_PATTERN: /^[a-zA-Z0-9_.]+$/,
  PASSWORD_MIN_LENGTH: 8,
  PASSWORD_MAX_LENGTH: 128,
  EMAIL_MAX_LENGTH: 254,
  VERIFICATION_TOKEN_EXPIRES_IN_SECONDS: 60 * 60,
  PASSWORD_RESET_TOKEN_EXPIRES_IN_SECONDS: 60 * 60,
  /** Accounts whose email is still unverified after this long are deleted (frees email + username). */
  UNVERIFIED_ACCOUNT_TTL_MS: 24 * 60 * 60 * 1000,
  /**
   * How often the auth cleanup runs (server.js): unverified accounts older than
   * UNVERIFIED_ACCOUNT_TTL_MS, expired password-reset tokens and expired sessions.
   */
  AUTH_CLEANUP_INTERVAL_MS: 15 * 60 * 1000,
});
