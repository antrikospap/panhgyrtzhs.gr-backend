import { Router } from 'express';
import eventsRoutes from './eventsRoutes.js';
import usersRoutes from './usersRoutes.js';
import userEventsRoutes from './userEventsRoutes.js';
import providersRoutes from './providersRoutes.js';

const router = Router();

router.use('/', eventsRoutes);
router.use('/', usersRoutes);
router.use('/', userEventsRoutes);
router.use('/', providersRoutes);

export default router;
