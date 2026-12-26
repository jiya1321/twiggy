import { NextFunction, Request, Response } from 'express';
import { getUserByToken } from '../services/authService';

const BEARER_PATTERN = /^Bearer\s+(\S+)$/i;

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Missing Authorization header. Expected "Authorization: Bearer <token>".',
    });
    return;
  }

  const match = authHeader.trim().match(BEARER_PATTERN);
  if (!match) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Invalid Authorization header format. Expected "Authorization: Bearer <token>".',
    });
    return;
  }

  const token = match[1];
  const user = getUserByToken(token);

  if (!user) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Invalid or unrecognized bearer token.',
    });
    return;
  }

  req.user = user;
  next();
}

/**
 * Attaches req.user when a valid Bearer token is provided, without blocking
 * anonymous requests (used on public discovery endpoints to apply user safety filters).
 */
export function optionalAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    next();
    return;
  }

  const match = authHeader.trim().match(BEARER_PATTERN);
  if (!match) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Invalid Authorization header format. Expected "Authorization: Bearer <token>".',
    });
    return;
  }

  const user = getUserByToken(match[1]);
  if (!user) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Invalid or unrecognized bearer token.',
    });
    return;
  }

  req.user = user;
  next();
}
