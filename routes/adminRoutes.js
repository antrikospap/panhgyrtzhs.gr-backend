import { Router } from 'express';
import * as adminController from '../controllers/adminController.js';
import { requireAuth, requireRole, methodNotAllowed } from '../middleware/auth.js';
import { rejectUnknownFields, validate } from '../middleware/validation.js';
import { isPositiveIntegerString, isTextUpTo, isValidEnumValue } from '../utils/validators.js';
import { UserRole } from '../config/constants.js';

/**
 * Admin area router. Every path is closed to the public for every HTTP method (the authentication
 * gate runs first via router.all); only ADMIN sessions get through.
 *   /admin                   - admin landing page after login (PLACEHOLDER)
 *   /users                   - GET: list every account, with optional filters
 *   /users/:userid/status    - PUT: ban / unban an account
 */
const router = Router();

const adminOnly = [requireAuth, requireRole(UserRole.ADMIN)];

router.all('/admin', ...adminOnly);
router.get('/admin', adminController.getAdminHome);
router.all('/admin', methodNotAllowed('GET', 'HEAD'));

/** GET /users?role=&isBanned=&search= — all accounts. An invalid filter is a 400, never ignored. */
router.all('/users', ...adminOnly);
router.get(
  '/users',
  rejectUnknownFields('query', ['role', 'isBanned', 'search']),
  validate('query', {
    role: { required: false, validator: (value) => isValidEnumValue(value, UserRole), message: 'role must be USER, PROVIDER or ADMIN.' },
    isBanned: { required: false, validator: (value) => value === 'true' || value === 'false', message: 'isBanned must be "true" or "false".' },
    search: { required: false, validator: isTextUpTo(100), message: 'search must be a text of at most 100 characters.' },
  }),
  adminController.listUsers,
);
router.all('/users', methodNotAllowed('GET', 'HEAD'));

/**
 * PUT /users/:userid/status — { isBanned }. The (\d+) constraint keeps it apart from the
 * /users/:username routes. Admin accounts can never be banned (403 CANNOT_BAN_ADMIN).
 */
const USER_STATUS = '/users/:userid(\\d+)/status';
router.all(USER_STATUS, ...adminOnly);
router.put(
  USER_STATUS,
  validate('params', {
    userid: { required: true, validator: isPositiveIntegerString, message: '"userid" must be a positive integer.' },
  }),
  rejectUnknownFields('body', ['isBanned']),
  validate('body', {
    isBanned: { required: true, validator: (value) => typeof value === 'boolean', message: 'isBanned must be true or false.' },
  }),
  adminController.updateUserStatus,
);
router.all(USER_STATUS, methodNotAllowed('PUT'));

export default router;
