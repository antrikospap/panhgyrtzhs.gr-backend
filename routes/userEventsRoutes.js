import { Router } from 'express';
import * as controller from '../controllers/userEventsController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
const userEventsPath = '/users/:userid';
const access = [requireAuth, controller.requireEventOwner];

router.get(`${userEventsPath}/my-events`, access, controller.getMyEvents);
router.post(`${userEventsPath}/my-events`, access, controller.addMyEvent);
router.put(`${userEventsPath}/events/:eventid`, access, controller.declareInterest);
router.post(`${userEventsPath}/events/:eventid/payment`, access, controller.prepayForEvent);
router.post(`${userEventsPath}/events/:eventid/reservation`, access, controller.reserveEvent);
router.put(`${userEventsPath}/past-events/:eventid`, access, controller.ratePastEvent);
router.get(`${userEventsPath}/recommendations/events`, access, controller.getUserRecommendedEvents);

export default router;
