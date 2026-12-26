import { Request, Response } from 'express';
import {
  createEvalSession,
  loginUser,
  registerUser,
  revokeToken,
  updateUserProfile,
  validateUserProfile,
} from '../services/authService';
import { sendCommerceError } from '../utils/errors';

const BEARER_PATTERN = /^Bearer\s+(\S+)$/i;

// POST /api/eval/token (preserved for evaluator testing)
export function issueEvalToken(req: Request, res: Response): void {
  const body = req.body as unknown;

  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    res.status(400).json({
      error: 'Invalid request body',
      message: 'Request body must be a JSON object containing a "profile" field.',
    });
    return;
  }

  const profileInput = (body as Record<string, unknown>).profile;
  const validation = validateUserProfile(profileInput);

  if (!validation.valid) {
    res.status(400).json({
      error: 'Invalid profile',
      message: 'Profile validation failed.',
      details: validation.errors,
    });
    return;
  }

  const session = createEvalSession(validation.profile);
  res.status(201).json(session);
}

// POST /api/auth/signup
export async function signupHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as unknown;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    res.status(400).json({
      error: 'Invalid request body',
      message: 'Request body must be a JSON object containing name, email, and password.',
    });
    return;
  }

  const { name, email, password, profile } = body as Record<string, unknown>;

  try {
    const session = await registerUser({ name, email, password, profile });
    res.status(201).json(session);
  } catch (err) {
    sendCommerceError(res, err);
  }
}

// POST /api/auth/login
export async function loginHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as unknown;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    res.status(400).json({
      error: 'Invalid request body',
      message: 'Request body must be a JSON object containing email and password.',
    });
    return;
  }

  const { email, password } = body as Record<string, unknown>;

  try {
    const session = await loginUser(email, password);
    res.status(200).json(session);
  } catch (err) {
    sendCommerceError(res, err);
  }
}

// POST /api/auth/logout (protected by requireAuth)
export function logoutHandler(req: Request, res: Response): void {
  const match = req.headers.authorization?.trim().match(BEARER_PATTERN);
  if (!match) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Missing Authorization Bearer token.',
    });
    return;
  }

  revokeToken(match[1]);
  res.status(200).json({
    ok: true,
    message: 'Logged out successfully.',
  });
}

// GET /api/me (protected by requireAuth middleware)
export function getMe(req: Request, res: Response): void {
  if (!req.user) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Authentication required.',
    });
    return;
  }

  res.status(200).json(req.user);
}

// PATCH /api/me/profile (protected by requireAuth middleware)
export function updateMeProfileHandler(req: Request, res: Response): void {
  if (!req.user) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Authentication required.',
    });
    return;
  }

  const body = req.body as unknown;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    res.status(400).json({
      error: 'Invalid request body',
      message: 'Request body must be a JSON object containing profile fields.',
    });
    return;
  }

  const validation = validateUserProfile(body);
  if (!validation.valid) {
    res.status(400).json({
      error: 'Invalid profile',
      message: 'Profile validation failed.',
      details: validation.errors,
    });
    return;
  }

  try {
    const rawName = (body as Record<string, unknown>).name;
    if (rawName !== undefined && typeof rawName !== 'string') {
      res.status(400).json({
        error: 'Invalid name',
        message: '"name" must be a string when provided.',
      });
      return;
    }
    const updated = updateUserProfile(
      req.user.id,
      validation.profile,
      rawName !== undefined ? rawName : undefined
    );
    res.status(200).json(updated);
  } catch (err) {
    sendCommerceError(res, err);
  }
}
