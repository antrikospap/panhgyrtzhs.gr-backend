import { Router } from 'express';
import eventsRoutes from './eventsRoutes.js';
import usersRoutes from './usersRoutes.js';
import userEventsRoutes from './userEventsRoutes.js';
import providersRoutes from './providersRoutes.js';
import adminRoutes from './adminRoutes.js';

const router = Router();

router.use('/', eventsRoutes);
router.use('/', usersRoutes);
router.use('/', userEventsRoutes);
router.use('/', providersRoutes);
router.use('/', adminRoutes);

export default router;
