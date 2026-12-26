import { Request, Response } from 'express';
import { getDatasetSummary } from '../services/datasetService';

// Handler for GET /api/health
export function getHealth(_req: Request, res: Response): void {
  res.status(200).json({
    status: 'ok',
    service: 'Twiggy Genie API',
    dataset: getDatasetSummary(),
  });
}
