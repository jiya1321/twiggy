import { Router } from 'express';
import {
  cancelOrderHandler,
  listOrdersHandler,
  placeOrderHandler,
  previewOrderHandler,
  reorderOrderHandler,
  trackOrderHandler,
} from '../controllers/order.controller';
import { requireAuth } from '../middleware/auth.middleware';

const router = Router();

// All order routes require Bearer token authentication
router.use(requireAuth);

// Mounted at /api/orders in app.ts
router.get('/', listOrdersHandler);
router.post('/preview', previewOrderHandler);
router.post('/', placeOrderHandler);
router.get('/:orderId', trackOrderHandler);
router.post('/:orderId/cancel', cancelOrderHandler);
router.post('/:orderId/reorder', reorderOrderHandler);

export default router;
