import { asyncHandler } from '../utils/helpers.js';
import { successResponse } from '../utils/responses.js';
import * as service from '../services/userEventsService.js';

/**
 * User events (my events, interest, reservations, payments, ratings, recommendations).
 * Access is enforced by the router (routes/userEventsRoutes.js): an authenticated, non-banned USER
 * acting on their own numeric id. Route params and bodies are validated there, so ids are converted
 * with Number() here; the service still checks the business rules.
 */

const userIdOf = (req) => Number(req.params.userid);
const eventIdOf = (req) => Number(req.params.eventid);

/** GET /users/{userid}/my-events */
export const getMyEvents = asyncHandler(async (req, res) => {
  res.status(200).json(successResponse(service.getMyEvents(userIdOf(req))));
});

/** POST /users/{userid}/my-events — { eventId, status } */
export const addMyEvent = asyncHandler(async (req, res) => {
  const result = service.addMyEvent(userIdOf(req), req.body.eventId, req.body.status);
  res.status(201).json(successResponse(result));
});

/** PUT /users/{userid}/events/{eventid} — { interest } */
export const declareInterest = asyncHandler(async (req, res) => {
  const result = service.declareInterest(userIdOf(req), eventIdOf(req), req.body.interest);
  res.status(200).json(successResponse(result));
});

/** POST /users/{userid}/events/{eventid}/reservation — { numberOfTickets } */
export const reserveEvent = asyncHandler(async (req, res) => {
  const result = service.reserveEvent(userIdOf(req), eventIdOf(req), req.body.numberOfTickets);
  res.status(201).json(successResponse(result));
});

/** POST /users/{userid}/events/{eventid}/payment — { numberOfTickets, paymentMethod } */
export const prepayForEvent = asyncHandler(async (req, res) => {
  const result = service.prepayForEvent(userIdOf(req), eventIdOf(req), req.body.numberOfTickets, req.body.paymentMethod);
  res.status(201).json(successResponse(result));
});

/** PUT /users/{userid}/past-events/{eventid} — { rating } */
export const ratePastEvent = asyncHandler(async (req, res) => {
  const result = service.ratePastEvent(userIdOf(req), eventIdOf(req), req.body.rating);
  res.status(200).json(successResponse(result));
});

/** GET /users/{userid}/recommendations/events */
export const getUserRecommendedEvents = asyncHandler(async (req, res) => {
  res.status(200).json(successResponse(service.getUserRecommendedEvents(userIdOf(req))));
});
