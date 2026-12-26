import { Router } from 'express';
import { getWeatherRecommendationsHandler } from '../controllers/weather.controller';
import { requireAuth } from '../middleware/auth.middleware';

const router = Router();

router.use(requireAuth);

// Mounted at /api/weather in app.ts
router.get('/recommendations', getWeatherRecommendationsHandler);

export default router;
