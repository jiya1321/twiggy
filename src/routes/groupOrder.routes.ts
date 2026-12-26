import { Router } from 'express';
import {
  addGroupItemHandler,
  createGroupHandler,
  getGroupHandler,
  joinGroupHandler,
  listGroupsHandler,
  placeGroupOrderHandler,
  removeGroupItemHandler,
} from '../controllers/groupOrder.controller';
import { requireAuth } from '../middleware/auth.middleware';

const router = Router();

router.use(requireAuth);

// Mounted at /api/groups in app.ts
router.post('/', createGroupHandler);
router.get('/', listGroupsHandler);
router.post('/join', joinGroupHandler);
router.get('/:groupId', getGroupHandler);
router.post('/:groupId/items', addGroupItemHandler);
router.delete('/:groupId/items/:itemId', removeGroupItemHandler);
router.post('/:groupId/place', placeGroupOrderHandler);

export default router;
