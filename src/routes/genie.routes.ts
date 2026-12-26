import { Router } from 'express';
import {
  deleteConversationHandler,
  genieChatHandler,
  genieChatStreamHandler,
  getConversationHandler,
  getMemoryHandler,
  listConversationsHandler,
} from '../controllers/genie.controller';
import { requireAuth } from '../middleware/auth.middleware';

const router = Router();

// All Genie endpoints require Bearer token authentication
router.use(requireAuth);

// Mounted at /api/genie in app.ts
router.post('/chat', genieChatHandler);
router.post('/chat/stream', genieChatStreamHandler);
router.get('/conversations', listConversationsHandler);
router.get('/conversations/:id', getConversationHandler);
router.delete('/conversations/:id', deleteConversationHandler);
router.get('/memory', getMemoryHandler);

export default router;
