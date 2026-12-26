import { Router } from 'express';
import {
  addCartItemHandler,
  clearCartHandler,
  removeCartItemHandler,
  updateCartItemHandler,
  viewCartHandler,
} from '../controllers/cart.controller';
import { requireAuth } from '../middleware/auth.middleware';

const router = Router();

// All cart routes require Bearer token authentication
router.use(requireAuth);

// Mounted at /api/cart in app.ts
router.post('/items', addCartItemHandler);
router.get('/', viewCartHandler);
router.patch('/items/:dishId', updateCartItemHandler);
router.delete('/items/:dishId', removeCartItemHandler);
router.delete('/', clearCartHandler);

export default router;
