import { Router } from 'express';
import {
  getRestaurant,
  getRestaurantMenu,
  listRestaurants,
  searchRestaurantsHandler,
} from '../controllers/restaurant.controller';
import { optionalAuth } from '../middleware/auth.middleware';

const router = Router();

// Mounted at /api/restaurants in app.ts
// Keep /search before /:id so Express does not treat "search" as a restaurant ID.
router.get('/search', optionalAuth, searchRestaurantsHandler);
router.get('/', listRestaurants);
router.get('/:id/menu', optionalAuth, getRestaurantMenu);
router.get('/:id', getRestaurant);

export default router;
