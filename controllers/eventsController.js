import { asyncHandler } from '../utils/helpers.js';
import { successResponse } from '../utils/responses.js';
import * as eventsService from '../services/eventsService.js';

/** GET /events — search events with filters (location, date, category, price). */
export const getEvents = asyncHandler(async (req, res) => {
  const { location, date, category, maxPrice } = req.query;
  const result = eventsService.getEvents({
    location,
    date,
    category,
    maxPrice: maxPrice !== undefined ? Number(maxPrice) : undefined,
  });
  res.status(200).json(successResponse(result));
});

/** GET /events/{eventid} — get event details. */
export const getEventById = asyncHandler(async (req, res) => {
  const event = eventsService.getEventById(Number(req.params.eventid));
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
