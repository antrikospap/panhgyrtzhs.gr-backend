/**
 * Shared constant enums, matching the enums defined in docs/swagger.json.
 */

export const ApprovalStatus = Object.freeze({
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
});

export const UserRole = Object.freeze({
  USER: 'USER',
  PROVIDER: 'PROVIDER',
  ADMIN: 'ADMIN',
});

export const PaymentMethod = Object.freeze({
  CARD: 'CARD',
  PAYPAL: 'PAYPAL',
  BANK_TRANSFER: 'BANK_TRANSFER',
});

export const MyEventStatus = Object.freeze({
  PURCHASED: 'PURCHASED',
  RESERVED: 'RESERVED',
  INTERESTED: 'INTERESTED',
});
