import { UserRole } from '../config/constants.js';
import { users } from '../data/users.js';
import { AppError } from '../middleware/errorHandler.js';
import { successResponse } from '../utils/responses.js';
import * as service from '../services/userEventsService.js';

function parseId(value) {
  const id = Number(value);
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(id) || id < 1) {
    throw new AppError('Expected a positive integer ID.', 400, 'VALIDATION_ERROR');
  }
  return id;
}

export function requireEventOwner(req, res, next) {
  const userId = parseId(req.params.userid);
  // The shared auth middleware must populate req.user from the verified session.
  if (req.user?.id == null) {
    throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
  }
  if (String(req.user.id) !== String(userId)) {
    throw new AppError('Access to another account is forbidden.', 403, 'FORBIDDEN');
  }

  const user = users.find((entry) => String(entry.id) === String(userId));
  if (!user) throw new AppError('User not found.', 404, 'NOT_FOUND');
  if (user.isBanned || user.role !== UserRole.USER) {
    throw new AppError('This account cannot perform user event actions.', 403, 'FORBIDDEN');
  }

  res.locals.userId = userId;
  next();
}

export function getMyEvents(req, res) {
  res.json(successResponse(service.getMyEvents(res.locals.userId)));
}

export function addMyEvent(req, res) {
  const { eventId, status } = req.body ?? {};
  const result = service.addMyEvent(res.locals.userId, parseId(eventId), status);
  res.status(201).json(successResponse(result));
}

export function declareInterest(req, res) {
  const result = service.declareInterest(res.locals.userId, parseId(req.params.eventid), req.body?.interest);
  res.json(successResponse(result));
}

export function reserveEvent(req, res) {
  const result = service.reserveEvent(
    res.locals.userId, parseId(req.params.eventid), req.body?.numberOfTickets,
  );
  res.status(201).json(successResponse(result));
}

export function prepayForEvent(req, res) {
  const result = service.prepayForEvent(
    res.locals.userId, parseId(req.params.eventid), req.body?.numberOfTickets, req.body?.paymentMethod,
  );
  res.status(201).json(successResponse(result));
}

export function ratePastEvent(req, res) {
  const result = service.ratePastEvent(res.locals.userId, parseId(req.params.eventid), req.body?.rating);
  res.json(successResponse(result));
}

export function getUserRecommendedEvents(req, res) {
  res.json(successResponse(service.getUserRecommendedEvents(res.locals.userId)));
}
