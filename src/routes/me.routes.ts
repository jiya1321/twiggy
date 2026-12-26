import { Router } from 'express';
import { getMe, updateMeProfileHandler } from '../controllers/auth.controller';
import { requireAuth } from '../middleware/auth.middleware';

const router = Router();

// Mounted at /api/me in app.ts (protected)
router.get('/', requireAuth, getMe);
router.patch('/profile', requireAuth, updateMeProfileHandler);

export default router;
