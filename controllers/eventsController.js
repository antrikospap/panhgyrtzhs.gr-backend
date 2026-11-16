import { asyncHandler } from '../utils/helpers.js';
import { successResponse } from '../utils/responses.js';
import * as eventsService from '../services/eventsService.js';
import { ApprovalStatus } from '../config/constants.js';

/** GET /events — search events with filters (location, date, category, price). Inputs are pre-validated by the route. */
export const getEvents = asyncHandler(async (req, res) => {
  const { location, date, category, maxPrice } = req.query;
  const result = eventsService.getEvents({
    location: location.trim(),
    date,
    category,
    maxPrice: maxPrice !== undefined ? Number(maxPrice) : undefined,
  });
  res.status(200).json(successResponse(result));
});

/**
 * GET /events/{eventid} — event details. Guests see APPROVED events only; the owning provider and
 * admins also see the event while PENDING/REJECTED (never cached in that case).
 */
export const getEventById = asyncHandler(async (req, res) => {
  const event = eventsService.getVisibleEventById(Number(req.params.eventid), req.user);
  if (event.status !== ApprovalStatus.APPROVED) res.set('Cache-Control', 'no-store');
  res.status(200).json(successResponse(event));
});

/** GET /best-events — best events of the previous week. */
export const getBestEvents = asyncHandler(async (req, res) => {
  const result = eventsService.getBestEvents();
  res.status(200).json(successResponse(result));
});

/** GET /recommendations/events — generic recommended events. */
export const getRecommendedEvents = asyncHandler(async (req, res) => {
  const result = eventsService.getRecommendedEvents();
  res.status(200).json(successResponse(result));
});

/** GET /events/pending — list pending event posts (admin). */
export const getPendingEvents = asyncHandler(async (req, res) => {
  const result = eventsService.getPendingEvents();
  res.status(200).json(successResponse(result));
});

/** PUT /events/{eventid}/status — approve or reject an event (admin). */
export const setEventStatus = asyncHandler(async (req, res) => {
  const event = eventsService.setEventStatus(Number(req.params.eventid), req.body.status);
  res.status(200).json(successResponse(event));
});
