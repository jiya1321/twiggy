import { Router } from 'express';
import {
  loginHandler,
  logoutHandler,
  signupHandler,
} from '../controllers/auth.controller';
import { requireAuth } from '../middleware/auth.middleware';

const router = Router();

// Mounted at /api/auth in app.ts
router.post('/signup', signupHandler);
router.post('/login', loginHandler);
router.post('/logout', requireAuth, logoutHandler);

export default router;
