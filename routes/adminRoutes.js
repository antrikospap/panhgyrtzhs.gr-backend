import { Router } from 'express';
import * as adminController from '../controllers/adminController.js';
import { requireAuth, requireRole, methodNotAllowed } from '../middleware/auth.js';
import { UserRole } from '../config/constants.js';

/**
 * Admin area router.
 * /admin — admin landing page after login (PLACEHOLDER). Closed to the public for every HTTP
 * method; only ADMIN sessions may open it.
 */
const router = Router();

router.all('/admin', requireAuth, requireRole(UserRole.ADMIN));
router.get('/admin', adminController.getAdminHome);
router.all('/admin', methodNotAllowed('GET', 'HEAD'));

export default router;
