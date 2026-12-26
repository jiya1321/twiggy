import { Request, Response } from 'express';
import { getDishById } from '../services/datasetService';

// GET /api/dishes/:id
export function getDish(req: Request<{ id: string }>, res: Response): void {
  const id = req.params.id.trim();

  if (!id) {
    res.status(400).json({
      error: 'Invalid dish ID',
      message: 'Dish ID must not be empty.',
    });
    return;
  }

  const dish = getDishById(id);

  if (!dish) {
    res.status(404).json({
      error: 'Dish not found',
      message: `No dish found with id "${id}".`,
    });
    return;
  }

  res.status(200).json(dish);
}
