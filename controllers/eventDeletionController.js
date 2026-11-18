import { asyncHandler } from '../utils/helpers.js';
import { successResponse } from '../utils/responses.js';
import * as eventDeletionService from '../services/eventDeletionService.js';
import { ApprovalStatus } from '../config/constants.js';

/** DELETE /providers/{providerid}/events/{eventid} — delete an event (published events need a request). */
export const deleteProviderEvent = asyncHandler(async (req, res) => {
  eventDeletionService.deleteProviderEvent(Number(req.params.providerid), Number(req.params.eventid), req.user);
  res.status(200).json(successResponse(null, 'Event deleted.'));
});

/** POST /providers/{providerid}/events/{eventid}/deletion-request(s) — ask the admins to delete a published event. */
export const requestEventDeletion = asyncHandler(async (req, res) => {
  const request = eventDeletionService.requestEventDeletion(
    Number(req.params.providerid),
    Number(req.params.eventid),
    req.body.reason,
  );
  res.status(201).json(successResponse(request, 'Deletion request submitted. An administrator will review it.'));
});

/** GET /providers/{providerid}/deletion-requests — the provider's deletion requests and their outcome. */
export const listProviderDeletionRequests = asyncHandler(async (req, res) => {
  const result = eventDeletionService.listProviderDeletionRequests(Number(req.params.providerid));
  res.status(200).json(successResponse(result));
});

/** GET /events/deletion-requests[?status=] — admin: requests with provider and event data. */
export const listDeletionRequests = asyncHandler(async (req, res) => {
  const result = eventDeletionService.listDeletionRequests({ status: req.query.status });
  res.status(200).json(successResponse(result));
});

/** GET /admin/event-deletion-requests — admin: every request, no filter (same listing, George's route). */
export const getEventDeletionRequests = listDeletionRequests;

/** GET /events/deletion-requests/{requestid} — admin: one request with provider and event data. */
export const getDeletionRequest = asyncHandler(async (req, res) => {
  const result = eventDeletionService.getDeletionRequest(Number(req.params.requestid));
  res.status(200).json(successResponse(result));
});

/** PUT /events/deletion-requests/{requestid}/status — admin: approve (delete the event) or reject. */
export const reviewDeletionRequest = asyncHandler(async (req, res) => {
  const { status, adminNote } = req.body;
  const result = eventDeletionService.reviewDeletionRequest(Number(req.params.requestid), { status, adminNote }, req.user);
  const message = status === ApprovalStatus.APPROVED ? 'Request approved. The event has been deleted.' : 'Request rejected. The event was kept.';
  res.status(200).json(successResponse(result, message));
});

/** PUT /admin/event-deletion-requests/{requestid}/status — admin: same review, George's route. */
export const reviewEventDeletionRequest = reviewDeletionRequest;
