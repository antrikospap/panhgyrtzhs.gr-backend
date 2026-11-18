import { eventDeletionRequests } from '../data/eventDeletionRequests.js';
import { events } from '../data/events.js';
import { successResponse } from '../utils/responses.js';
import { AppError } from '../middleware/errorHandler.js';
import { asyncHandler, getNextId } from '../utils/helpers.js';
import { ApprovalStatus } from '../config/constants.js';

/**
 * Controller handling Event Deletion Requests (submitted by providers for approved events 
 * and reviewed/moderated by admins).
 */

/**
 * 1. POST /providers/{providerid}/events/{eventid}/deletion-request
 * Allows a provider to request deletion of an already approved/published event.
 */
export const requestEventDeletion = asyncHandler(async (req, res) => {
  const providerId = parseInt(req.params.providerid, 10);
  const eventId = parseInt(req.params.eventid, 10);
  const { reason } = req.body;

  if (!reason || typeof reason !== 'string' || reason.trim() === '') {
    throw new AppError('A valid reason for deletion is required.', 400, 'VALIDATION_ERROR');
  }

  // Find the event and ensure it belongs to this provider
  const event = events.find((e) => e.eventID === eventId && e.providerId === providerId);
  if (!event) {
    throw new AppError('Event not found or unauthorized.', 404, 'NOT_FOUND');
  }

  // Only approved events require a deletion request process
  if (event.status !== ApprovalStatus.APPROVED) {
    throw new AppError('Only approved events require a deletion request. Unapproved events can be deleted directly.', 400, 'INVALID_REQUEST');
  }

  // Check if a pending deletion request already exists for this event
  const existingRequest = eventDeletionRequests.find(
    (reqItem) => reqItem.eventId === eventId && reqItem.status === ApprovalStatus.PENDING
  );
  if (existingRequest) {
    throw new AppError('A pending deletion request already exists for this event.', 400, 'CONFLICT');
  }

  const newRequestId = getNextId(eventDeletionRequests);
  const newDeletionRequest = {
    id: newRequestId,
    eventId,
    providerId,
    reason: reason.trim(),
    status: ApprovalStatus.PENDING,
    requestedAt: new Date().toISOString(),
    reviewedAt: null,
    reviewedBy: null,
    adminNote: null,
    eventSnapshot: null,
  };

  eventDeletionRequests.push(newDeletionRequest);

  return res.status(201).json(
    successResponse(newDeletionRequest, 'Event deletion request submitted successfully and is pending admin review.')
  );
});

/**
 * 2. GET /admin/event-deletion-requests
 * Retrieves all event deletion requests for admin review.
 */
export const getEventDeletionRequests = asyncHandler(async (req, res) => {
  return res.json(successResponse(eventDeletionRequests, 'Event deletion requests retrieved successfully.'));
});

/**
 * 3. PUT /admin/event-deletion-requests/{requestid}/status
 * Admin reviews (approves or rejects) an event deletion request.
 * If approved, the event is permanently removed from the events list.
 */
export const reviewEventDeletionRequest = asyncHandler(async (req, res) => {
  const requestId = parseInt(req.params.requestid, 10);
  const { status, adminNote } = req.body;

  if (![ApprovalStatus.APPROVED, ApprovalStatus.REJECTED].includes(status)) {
    throw new AppError('Invalid status. Must be APPROVED or REJECTED.', 400, 'VALIDATION_ERROR');
  }

  if (status === ApprovalStatus.REJECTED && (!adminNote || adminNote.trim() === '')) {
    throw new AppError('An admin note is required when rejecting a deletion request.', 400, 'VALIDATION_ERROR');
  }

  const deletionRequest = eventDeletionRequests.find((r) => r.id === requestId);
  if (!deletionRequest) {
    throw new AppError('Deletion request not found.', 404, 'NOT_FOUND');
  }

  if (deletionRequest.status !== ApprovalStatus.PENDING) {
    throw new AppError('This deletion request has already been reviewed.', 400, 'CONFLICT');
  }

  const adminUserId = req.user ? req.user.id : 1; // Fallback to admin id if req.user is absent

  deletionRequest.status = status;
  deletionRequest.reviewedAt = new Date().toISOString();
  deletionRequest.reviewedBy = adminUserId;
  deletionRequest.adminNote = adminNote ? adminNote.trim() : null;

  if (status === ApprovalStatus.APPROVED) {
    // Find and remove the event, taking a snapshot for audit trail
    const eventIndex = events.findIndex((e) => e.eventID === deletionRequest.eventId);
    if (eventIndex !== -1) {
      deletionRequest.eventSnapshot = { ...events[eventIndex] };
      events.splice(eventIndex, 1);
    }
  }

  return res.json(
    successResponse(
      deletionRequest,
      status === ApprovalStatus.APPROVED
        ? 'Deletion request approved and event successfully deleted.'
        : 'Deletion request rejected.'
    )
  );
});