import { Router } from 'express';
import { getDish } from '../controllers/dish.controller';

const router = Router();

// Mounted at /api/dishes in app.ts
router.get('/:id', getDish);

export default router;
