import { Request, Response } from 'express';
import { getWeatherRecommendationsForUser } from '../services/weatherService';
import { sendCommerceError } from '../utils/errors';

// GET /api/weather/recommendations (protected by requireAuth)
export async function getWeatherRecommendationsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized', message: 'Authentication required.' });
    return;
  }

  try {
    const recommendations = await getWeatherRecommendationsForUser(req.user);
    res.status(200).json(recommendations);
  } catch (err) {
    sendCommerceError(res, err);
  }
}
