import { Router } from 'express';
import * as controller from '../controllers/userEventsController.js';
import { requireAuth, requireRole, requireSelf, methodNotAllowed } from '../middleware/auth.js';
import { rejectUnknownFields, validate } from '../middleware/validation.js';
import { isIntegerBetween, isPositiveInteger, isPositiveIntegerString, isValidEnumValue } from '../utils/validators.js';
import { MyEventStatus, PaymentMethod, ReservationRules, UserRole } from '../config/constants.js';

/**
 * User events router: the logged-in USER's own event list, interest, reservations, payments,
 * ratings and recommendations, all on /users/{userid}/...
 *
 * Every path is closed to the public for every HTTP method: the gate runs first via router.all.
 * Only the account itself may use it (requireSelf on the numeric id; admins and providers are NOT
 * exempt, they have no "my events"). Role and ban status come from the Better Auth session
 * (requireAuth rejects banned accounts). Ids are validated with isPositiveIntegerString (400), and
 * unsupported methods get 405.
 */
const router = Router();

const userOnly = [requireAuth, requireRole(UserRole.USER), requireSelf('userid', { field: 'id' })];

const idParam = (name) => ({
  [name]: { required: true, validator: isPositiveIntegerString, message: `"${name}" must be a positive integer.` },
});
const userParams = validate('params', idParam('userid'));
const userEventParams = validate('params', { ...idParam('userid'), ...idParam('eventid') });

const numberOfTickets = {
  required: true,
  validator: isIntegerBetween(1, ReservationRules.MAX_TICKETS_PER_USER),
  message: `numberOfTickets must be an integer from 1 to ${ReservationRules.MAX_TICKETS_PER_USER}.`,
};

/** /users/{userid}/my-events — GET the list, POST add an event to it ({ eventId, status }). */
const MY_EVENTS = '/users/:userid/my-events';
router.all(MY_EVENTS, ...userOnly);
router.get(MY_EVENTS, userParams, controller.getMyEvents);
router.post(
  MY_EVENTS,
  userParams,
  rejectUnknownFields('body', ['eventId', 'status']),
  validate('body', {
    eventId: { required: true, validator: isPositiveInteger, message: 'eventId must be a positive integer.' },
    status: {
      required: true,
      validator: (value) => isValidEnumValue(value, MyEventStatus),
      message: `status must be one of ${Object.values(MyEventStatus).join(', ')}.`,
    },
  }),
  controller.addMyEvent,
);
router.all(MY_EVENTS, methodNotAllowed('GET', 'HEAD', 'POST'));

/** /users/{userid}/events/{eventid} — PUT declare or withdraw interest ({ interest }). */
const EVENT_INTEREST = '/users/:userid/events/:eventid';
router.all(EVENT_INTEREST, ...userOnly);
router.put(
  EVENT_INTEREST,
  userEventParams,
  rejectUnknownFields('body', ['interest']),
  validate('body', {
    interest: { required: true, validator: (value) => typeof value === 'boolean', message: 'interest must be true or false.' },
  }),
  controller.declareInterest,
);
router.all(EVENT_INTEREST, methodNotAllowed('PUT'));

/** /users/{userid}/events/{eventid}/payment — POST pay for tickets ({ numberOfTickets, paymentMethod }). */
const EVENT_PAYMENT = '/users/:userid/events/:eventid/payment';
router.all(EVENT_PAYMENT, ...userOnly);
router.post(
  EVENT_PAYMENT,
  userEventParams,
  rejectUnknownFields('body', ['numberOfTickets', 'paymentMethod']),
  validate('body', {
    numberOfTickets,
    paymentMethod: {
      required: true,
      validator: (value) => isValidEnumValue(value, PaymentMethod),
      message: `paymentMethod must be one of ${Object.values(PaymentMethod).join(', ')}.`,
    },
  }),
  controller.prepayForEvent,
);
router.all(EVENT_PAYMENT, methodNotAllowed('POST'));

/** /users/{userid}/events/{eventid}/reservation — POST reserve tickets ({ numberOfTickets }). */
const EVENT_RESERVATION = '/users/:userid/events/:eventid/reservation';
router.all(EVENT_RESERVATION, ...userOnly);
router.post(
  EVENT_RESERVATION,
  userEventParams,
  rejectUnknownFields('body', ['numberOfTickets']),
  validate('body', { numberOfTickets }),
  controller.reserveEvent,
);
router.all(EVENT_RESERVATION, methodNotAllowed('POST'));

/** /users/{userid}/past-events/{eventid} — PUT rate a past event ({ rating }: integer 1-5). */
const PAST_EVENT = '/users/:userid/past-events/:eventid';
router.all(PAST_EVENT, ...userOnly);
router.put(
  PAST_EVENT,
  userEventParams,
  rejectUnknownFields('body', ['rating']),
  validate('body', {
    rating: { required: true, validator: isIntegerBetween(1, 5), message: 'rating must be an integer between 1 and 5.' },
  }),
  controller.ratePastEvent,
);
router.all(PAST_EVENT, methodNotAllowed('PUT'));

/** /users/{userid}/recommendations/events — GET events picked for this user. */
const RECOMMENDATIONS = '/users/:userid/recommendations/events';
router.all(RECOMMENDATIONS, ...userOnly);
router.get(RECOMMENDATIONS, userParams, controller.getUserRecommendedEvents);
router.all(RECOMMENDATIONS, methodNotAllowed('GET', 'HEAD'));

export default router;
