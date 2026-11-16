import { Router } from 'express';
import * as eventsController from '../controllers/eventsController.js';
import * as eventDeletionController from '../controllers/eventDeletionController.js';
import { validate } from '../middleware/validation.js';
import { requireAuth, requireRole, optionalAuth } from '../middleware/auth.js';
import {
  isNonNegativeAmountString,
  isPositiveIntegerString,
  isTextUpTo,
  isValidDateString,
  isValidEnumValue,
} from '../utils/validators.js';
import { ApprovalStatus, DeletionRequestRules, EventCategory, EventSearchRules, UserRole } from '../config/constants.js';

const adminOnly = [requireAuth, requireRole(UserRole.ADMIN)];

const eventIdParam = {
  eventid: { required: true, validator: isPositiveIntegerString, message: '"eventid" must be a positive integer.' },
};

/**
 * Events router — events catalog & moderation (owned by role A).
 */
const router = Router();

/**
 * GET /events — public search. Every parameter is validated; an invalid optional filter is a 400,
 * never silently ignored. Repeated parameters (?category=A&category=B) arrive as arrays and fail.
 */
router.get(
  '/events',
  validate('query', {
    location: {
      required: true,
      validator: isTextUpTo(EventSearchRules.LOCATION_MAX_LENGTH),
      message: `Location is required (at most ${EventSearchRules.LOCATION_MAX_LENGTH} characters).`,
    },
    date: { required: true, validator: isValidDateString, message: 'A valid calendar date (YYYY-MM-DD) is required.' },
    category: {
      required: false,
      validator: (value) => isValidEnumValue(value, EventCategory),
      message: `Category must be one of ${Object.values(EventCategory).join(', ')}.`,
    },
    maxPrice: {
      required: false,
      validator: isNonNegativeAmountString,
      message: 'maxPrice must be a non-negative number with at most 2 decimals (e.g. 15 or 12.50).',
    },
  }),
  eventsController.getEvents,
);

router.get('/events/pending', ...adminOnly, eventsController.getPendingEvents);

// Event deletion requests (admin review). Registered before '/events/:eventid' so the literal
// path segment "deletion-requests" is not captured as an event id.
router.get(
  '/events/deletion-requests',
  ...adminOnly,
  validate('query', {
    status: {
      required: false,
      validator: (value) => isValidEnumValue(value, ApprovalStatus),
      message: 'Status must be one of PENDING, APPROVED, REJECTED.',
    },
  }),
  eventDeletionController.listDeletionRequests,
);

router.get(
  '/events/deletion-requests/:requestid',
  ...adminOnly,
  validate('params', {
    requestid: { required: true, validator: isPositiveIntegerString, message: '"requestid" must be a positive integer.' },
  }),
  eventDeletionController.getDeletionRequest,
);

router.put(
  '/events/deletion-requests/:requestid/status',
  ...adminOnly,
  validate('params', {
    requestid: { required: true, validator: isPositiveIntegerString, message: '"requestid" must be a positive integer.' },
  }),
  validate('body', {
    status: {
      required: true,
      validator: (value) => value === ApprovalStatus.APPROVED || value === ApprovalStatus.REJECTED,
      message: 'Status must be APPROVED or REJECTED.',
    },
    adminNote: {
      required: false,
      validator: isTextUpTo(DeletionRequestRules.ADMIN_NOTE_MAX_LENGTH),
      message: `adminNote must be a non-empty text of at most ${DeletionRequestRules.ADMIN_NOTE_MAX_LENGTH} characters.`,
    },
  }),
  eventDeletionController.reviewDeletionRequest,
);

router.get(
  '/events/:eventid',
  validate('params', eventIdParam),
  optionalAuth,
  eventsController.getEventById,
);

router.get('/best-events', eventsController.getBestEvents);

router.get('/recommendations/events', eventsController.getRecommendedEvents);

router.put(
  '/events/:eventid/status',
  ...adminOnly,
  validate('params', eventIdParam),
  validate('body', {
    status: {
      required: true,
      validator: (value) => isValidEnumValue(value, ApprovalStatus),
      message: 'Status must be one of PENDING, APPROVED, REJECTED.',
    },
  }),
  eventsController.setEventStatus,
);

export default router;
