import { Request, Response } from 'express';
import {
  addToCart,
  clearCart,
  removeCartItem,
  updateCartItem,
  viewCart,
} from '../services/cartService';
import { sendCommerceError } from '../utils/errors';

function requireUserId(req: Request, res: Response): string | null {
  if (!req.user) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Authentication required.',
    });
    return null;
  }
  return req.user.id;
}

// POST /api/cart/items
export function addCartItemHandler(req: Request, res: Response): void {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const body = req.body as unknown;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    res.status(400).json({
      error: 'Invalid request body',
      message: 'Request body must be a JSON object with "dishId" and "quantity".',
    });
    return;
  }

  // Deliberately ignore any client-supplied price fields; prices always come from the dataset.
  const { dishId, quantity } = body as Record<string, unknown>;

  try {
    const cart = addToCart(userId, typeof dishId === 'string' ? dishId : '', quantity);
    res.status(200).json(cart);
  } catch (err) {
    sendCommerceError(res, err);
  }
}

// GET /api/cart
export function viewCartHandler(req: Request, res: Response): void {
  const userId = requireUserId(req, res);
  if (!userId) return;

  res.status(200).json(viewCart(userId));
}

// PATCH /api/cart/items/:dishId
export function updateCartItemHandler(
  req: Request<{ dishId: string }>,
  res: Response
): void {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const body = req.body as unknown;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    res.status(400).json({
      error: 'Invalid request body',
      message: 'Request body must be a JSON object with "quantity".',
    });
    return;
  }

  const { quantity } = body as Record<string, unknown>;

  try {
    const cart = updateCartItem(userId, req.params.dishId, quantity);
    res.status(200).json(cart);
  } catch (err) {
    sendCommerceError(res, err);
  }
}

// DELETE /api/cart/items/:dishId
export function removeCartItemHandler(
  req: Request<{ dishId: string }>,
  res: Response
): void {
  const userId = requireUserId(req, res);
  if (!userId) return;

  try {
    const cart = removeCartItem(userId, req.params.dishId);
    res.status(200).json(cart);
  } catch (err) {
    sendCommerceError(res, err);
  }
}

// DELETE /api/cart
export function clearCartHandler(req: Request, res: Response): void {
  const userId = requireUserId(req, res);
  if (!userId) return;

  res.status(200).json(clearCart(userId));
}
