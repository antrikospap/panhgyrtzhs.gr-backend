import { asyncHandler } from '../utils/helpers.js';
import { successResponse } from '../utils/responses.js';
import * as providerRegistrationService from '../services/providerRegistrationService.js';

/**
 * POST /providersignup — a guest applies as a provider. Same response whether or not the email is
 * registered (the service guarantees it).
 */
export const providerSignup = asyncHandler(async (req, res) => {
  const { fullName, organization, email, phone, area, password, verificationFiles } = req.body;
  const result = await providerRegistrationService.submitProviderSignup(
    { fullName, organization, email, phone, area, password, verificationFiles },
    req.headers,
  );
  res
    .status(201)
    .json(
      successResponse(
        result,
        'Your submission has been received successfully. Verify your email address with the link we sent; an administrator will then review your registration.',
      ),
    );
});

/** GET /providers/registration-requests?status= — admin list. */
export const listRegistrationRequests = asyncHandler(async (req, res) => {
  const requests = await providerRegistrationService.listRegistrationRequests({ status: req.query.status });
  res.status(200).json(successResponse(requests));
});

/** GET /providers/registration-requests/{requestid}/documents — admin. */
export const listRequestDocuments = asyncHandler(async (req, res) => {
  const documents = providerRegistrationService.listRequestDocuments(Number(req.params.requestid));
  res.status(200).json(successResponse(documents));
});

/** PUT /providers/registration-requests/{requestid}/status — admin approves or rejects. */
export const reviewRegistrationRequest = asyncHandler(async (req, res) => {
  const { status, adminNote } = req.body;
  const request = await providerRegistrationService.reviewRegistrationRequest(
    Number(req.params.requestid),
    { status, adminNote },
    req.user,
  );
  const message =
    request.status === 'APPROVED'
      ? 'Registration approved. The account is now a provider and the applicant was notified.'
      : 'Registration rejected. The applicant was notified.';
  res.status(200).json(successResponse(request, message));
});
