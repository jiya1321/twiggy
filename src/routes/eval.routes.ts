import { Router } from 'express';
import { issueEvalToken } from '../controllers/auth.controller';

const router = Router();

// Mounted at /api/eval in app.ts -> POST /api/eval/token
router.post('/token', issueEvalToken);

export default router;
