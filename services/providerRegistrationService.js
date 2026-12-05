import { APIError } from 'better-auth/api';
import { auth } from '../config/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { ApprovalStatus, UserRole } from '../config/constants.js';
import { registrationRequests } from '../data/registrationRequests.js';
import { providerDocuments } from '../data/providerDocuments.js';
import { createIdSequence } from '../utils/ids.js';
import { uniqueUsernameCandidates, usernameBase } from '../utils/usernames.js';
import { registerAccount } from './authService.js';
import { setProviderDetails } from './usersService.js';
import { sendProviderApprovedNotice, sendProviderRejectedNotice } from './emailService.js';

const nextRequestId = createIdSequence(registrationRequests);
const nextDocumentId = createIdSequence(providerDocuments);

/**
 * Provider onboarding.
 *
 * Lifecycle:
 *   1. A guest submits POST /providersignup. A normal account is created (role USER, username
 *      generated from the organization) plus a PENDING registration request linked by `userId`.
 *      The applicant verifies their email like any user and can use the site as a normal user.
 *   2. An admin approves or rejects the request. Approval (verified, non-banned account only) turns
 *      the account's role into PROVIDER in the Better Auth store (mirrored into data/users.js by the
 *      user-update hook) and stores the provider profile fields. requireAuth reads the role from the
 *      store on every request, so it applies immediately; the next login lands on /providers/{id}.
 *      Rejection keeps the account as a normal user. The applicant is emailed either way.
 *   3. If the applicant's account is deleted (account deletion or the 24h purge of unverified
 *      accounts), its PENDING requests are withdrawn. A later sign-up with the same email never
 *      replaces the account, so it never withdraws the request either
 *      (withdrawPendingRequests, called by the user-delete hook in config/auth.js).
 */

/**
 * @param {number} requestId
 * @returns {import('../data/registrationRequests.js').RegistrationRequest}
 * @throws {AppError} 404 NOT_FOUND
 */
function findRequest(requestId) {
  const request = registrationRequests.find((r) => r.id === requestId);
  if (!request) {
    throw new AppError(`Registration request ${requestId} not found.`, 404, 'NOT_FOUND');
  }
  return request;
}

/**
 * A readable name for an uploaded document: the file name at the end of its URL.
 * @param {string} url - validated https URL
 * @param {number} index - position in the submission (for the fallback name)
 */
function documentName(url, index) {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).at(-1) ?? '');
    if (last) return last.slice(0, 200);
  } catch {
    // malformed escape sequence: use the fallback
  }
  return `Document ${index + 1}`;
}

/**
 * Admin view of a request, enriched with the live account state.
 * @param {import('../data/registrationRequests.js').RegistrationRequest} request
 * @param {Object|null} account - the applicant's Better Auth user row, if any
 */
function toRequestView(request, account) {
  return {
    id: request.id,
    providerName: request.providerName,
    email: request.email,
    status: request.status,
    fullName: request.fullName,
    phone: request.phone,
    area: request.area,
    userId: request.userId,
    username: account?.username ?? null,
    emailVerified: account ? Boolean(account.emailVerified) : null,
    documentCount: providerDocuments.filter((d) => d.requestId === request.id).length,
    submittedAt: request.submittedAt,
    reviewedAt: request.reviewedAt,
    reviewedBy: request.reviewedBy,
    adminNote: request.adminNote,
  };
}

/**
 * Handles POST /providersignup. Creates the account (with a generated, unique username) and, when
 * an account was actually created, the PENDING request and its documents.
 *
 * The result is ALWAYS the same, so it never reveals whether the email is registered: for a
 * registered email no account or request is created and Better Auth emails the real owner instead.
 *
 * @param {{fullName: string, organization: string, email: string, phone: string, area: string,
 *   password: string, verificationFiles: string[]}} data - validated sign-up fields
 * @param {import('http').IncomingHttpHeaders} [headers]
 * @returns {Promise<{email: string, status: 'PENDING'}>}
 * @throws {AppError} 409 USERNAME_UNAVAILABLE when no free username could be generated
 */
export async function submitProviderSignup(data, headers = {}) {
  const { fullName, organization, email, phone, area, password, verificationFiles } = data;
  const context = await auth.$context;

  for (const username of uniqueUsernameCandidates(usernameBase(organization, email))) {
    const taken = await context.adapter.findOne({ model: 'user', where: [{ field: 'username', value: username }] });
    if (taken) continue;

    let account;
    try {
      account = await registerAccount({ username, name: fullName.trim(), email, password }, headers);
    } catch (error) {
      // Taken between the check and the insert: try the next candidate.
      if (error instanceof APIError && error.body?.code === 'USERNAME_IS_ALREADY_TAKEN') continue;
      throw error;
    }

    if (account.userId !== null) {
      const request = {
        id: nextRequestId(),
        userId: account.userId,
        providerName: organization.trim(),
        fullName: fullName.trim(),
        email: account.email,
        phone: phone.trim(),
        area: area.trim(),
        status: ApprovalStatus.PENDING,
        submittedAt: new Date().toISOString(),
        reviewedAt: null,
        reviewedBy: null,
        adminNote: null,
      };
      registrationRequests.push(request);
      verificationFiles.forEach((url, index) => {
        providerDocuments.push({ id: nextDocumentId(), requestId: request.id, name: documentName(url, index), url });
      });
    }
    return { email: account.email, status: ApprovalStatus.PENDING };
  }

  throw new AppError(
    'No username could be created for this organization. Use a more specific organization name.',
    409,
    'USERNAME_UNAVAILABLE',
  );
}

/**
 * Admin: every registration request, optionally filtered by status, oldest first.
 * @param {{status?: string}} [filters]
 * @returns {Promise<ReturnType<typeof toRequestView>[]>}
 */
export async function listRegistrationRequests({ status } = {}) {
  const context = await auth.$context;
  const accounts = new Map((await context.adapter.findMany({ model: 'user' })).map((u) => [Number(u.id), u]));
  return registrationRequests
    .filter((request) => status === undefined || request.status === status)
    .map((request) => toRequestView(request, request.userId === null ? null : accounts.get(request.userId) ?? null))
    .sort((a, b) => a.id - b.id);
}

/**
 * Admin: the documents submitted with a request.
 * @param {number} requestId
 * @returns {Array<{id: number, requestId: number, name: string, url: string}>}
 * @throws {AppError} 404 NOT_FOUND
 */
export function listRequestDocuments(requestId) {
  const request = findRequest(requestId);
  return providerDocuments
    .filter((document) => document.requestId === request.id)
    .map(({ id, name, url }) => ({ id, requestId: request.id, name, url }));
}

/**
 * Admin: approves or rejects a PENDING registration request (see the lifecycle above).
 * @param {number} requestId
 * @param {{status: string, adminNote?: string}} decision
 * @param {{id: number}} admin - the reviewing admin (req.user)
 * @returns {Promise<ReturnType<typeof toRequestView>>} the reviewed request
 * @throws {AppError} 404; 409 REQUEST_ALREADY_REVIEWED / ACCOUNT_MISSING / EMAIL_NOT_VERIFIED /
 *   ACCOUNT_BANNED; 400 VALIDATION_ERROR (rejection without a note)
 */
export async function reviewRegistrationRequest(requestId, { status, adminNote }, admin) {
  const request = findRequest(requestId);

  if (request.status !== ApprovalStatus.PENDING) {
    throw new AppError(`This request was already ${request.status}.`, 409, 'REQUEST_ALREADY_REVIEWED');
  }
  if (status !== ApprovalStatus.APPROVED && status !== ApprovalStatus.REJECTED) {
    throw new AppError('Status must be APPROVED or REJECTED.', 400, 'VALIDATION_ERROR');
  }
  const note = adminNote?.trim() || null;
  if (status === ApprovalStatus.REJECTED && !note) {
    throw new AppError('An adminNote explaining the rejection is required.', 400, 'VALIDATION_ERROR');
  }

  const context = await auth.$context;
  let account = request.userId === null ? null : await context.internalAdapter.findUserById(String(request.userId));

  if (status === ApprovalStatus.APPROVED) {
    if (!account) {
      throw new AppError('This request has no account to promote. Ask the applicant to sign up again.', 409, 'ACCOUNT_MISSING');
    }
    if (!account.emailVerified) {
      throw new AppError('The applicant has not verified their email address yet.', 409, 'EMAIL_NOT_VERIFIED');
    }
    if (account.isBanned) {
      throw new AppError('The applicant\'s account is banned.', 409, 'ACCOUNT_BANNED');
    }
    account = await context.internalAdapter.updateUser(account.id, { role: UserRole.PROVIDER });
    setProviderDetails(Number(account.id), { organization: request.providerName, phone: request.phone, area: request.area });
    void sendProviderApprovedNotice({ to: account.email, username: account.username, displayName: request.fullName });
  } else {
    void sendProviderRejectedNotice({ to: account?.email ?? request.email, displayName: request.fullName, adminNote: note });
  }

  request.status = status;
  request.adminNote = note;
  request.reviewedAt = new Date().toISOString();
  request.reviewedBy = admin.id;
  return toRequestView(request, account);
}

/**
 * Withdraws (deletes) the PENDING registration requests of an account that no longer exists, with
 * their documents. Reviewed requests are kept as history. Called by the user-delete hook in
 * config/auth.js.
 * @param {number} userId
 * @returns {number} how many requests were withdrawn
 */
export function withdrawPendingRequests(userId) {
  const withdrawn = new Set(
    registrationRequests.filter((r) => r.userId === userId && r.status === ApprovalStatus.PENDING).map((r) => r.id),
  );
  if (withdrawn.size === 0) return 0;
  for (let i = registrationRequests.length - 1; i >= 0; i--) {
    if (withdrawn.has(registrationRequests[i].id)) registrationRequests.splice(i, 1);
  }
  for (let i = providerDocuments.length - 1; i >= 0; i--) {
    if (withdrawn.has(providerDocuments[i].requestId)) providerDocuments.splice(i, 1);
  }
  return withdrawn.size;
}
