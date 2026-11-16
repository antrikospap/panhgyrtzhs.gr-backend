import { Router } from 'express';
import * as eventsController from '../controllers/eventsController.js';
import { validate } from '../middleware/validation.js';
import { auth } from '../middleware/auth.js';
import { isNonEmptyString, isValidDateString, isValidEnumValue } from '../utils/validators.js';
import { ApprovalStatus } from '../config/constants.js';

/**
 * Events router — events catalog & moderation (owned by role A).
 */
const router = Router();

router.get(
  '/events',
  validate('query', {
    location: { required: true, validator: isNonEmptyString, message: 'Location is required.' },
    date: { required: true, validator: isValidDateString, message: 'A valid date (YYYY-MM-DD) is required.' },
  }),
  eventsController.getEvents,
);

router.get('/events/pending', auth, eventsController.getPendingEvents);

router.get('/events/:eventid', eventsController.getEventById);

router.get('/best-events', eventsController.getBestEvents);

router.get('/recommendations/events', eventsController.getRecommendedEvents);

router.put(
  '/events/:eventid/status',
  auth,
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
