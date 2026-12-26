import { Router } from 'express';
import { getHealth } from '../controllers/health.controller';

const router = Router();

// Mounted at /api/health in app.ts -> responds to GET /api/health
router.get('/', getHealth);

export default router;
