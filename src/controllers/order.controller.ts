import { Request, Response } from 'express';
import {
  cancelOrder,
  listOrdersByUser,
  placeOrder,
  previewOrder,
  reorderOrder,
  trackOrder,
} from '../services/orderService';
import { LocationCoords } from '../types/commerce.types';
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

function parseOptionalLocation(
  body: unknown
): { location?: LocationCoords; error?: string } {
  if (body === undefined || body === null) {
    return {};
  }

  if (typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Request body must be a JSON object.' };
  }

  const record = body as Record<string, unknown>;
  const hasLat = record.lat !== undefined;
  const hasLng = record.lng !== undefined;

  if (!hasLat && !hasLng) {
    return {};
  }

  if (hasLat !== hasLng) {
    return { error: 'Provide both "lat" and "lng" together, or omit both.' };
  }

  if (typeof record.lat !== 'number' || !Number.isFinite(record.lat) || record.lat < -90 || record.lat > 90) {
    return { error: '"lat" must be a valid number between -90 and 90.' };
  }

  if (typeof record.lng !== 'number' || !Number.isFinite(record.lng) || record.lng < -180 || record.lng > 180) {
    return { error: '"lng" must be a valid number between -180 and 180.' };
  }

  return { location: { lat: record.lat, lng: record.lng } };
}

// POST /api/orders/preview
export function previewOrderHandler(req: Request, res: Response): void {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const { location, error } = parseOptionalLocation(req.body);
  if (error) {
    res.status(400).json({
      error: 'Invalid location',
      message: error,
    });
    return;
  }

  try {
    const preview = previewOrder(userId, { userLocation: location });
    res.status(200).json(preview);
  } catch (err) {
    sendCommerceError(res, err);
  }
}

// POST /api/orders
export function placeOrderHandler(req: Request, res: Response): void {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const body = req.body as unknown;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    res.status(400).json({
      error: 'Invalid request body',
      message: 'Request body must be a JSON object containing "confirmationId".',
    });
    return;
  }

  // Never trust client-supplied total or userId; only read confirmation IDs.
  const { confirmationId, highValueConfirmationId } = body as Record<string, unknown>;

  try {
    const order = placeOrder(
      userId,
      typeof confirmationId === 'string' ? confirmationId : '',
      typeof highValueConfirmationId === 'string' ? highValueConfirmationId : undefined
    );
    res.status(201).json(order);
  } catch (err) {
    sendCommerceError(res, err);
  }
}

// GET /api/orders
export function listOrdersHandler(req: Request, res: Response): void {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const orders = listOrdersByUser(userId);
  res.status(200).json({ count: orders.length, orders });
}

// GET /api/orders/:orderId
export function trackOrderHandler(
  req: Request<{ orderId: string }>,
  res: Response
): void {
  const userId = requireUserId(req, res);
  if (!userId) return;

  try {
    const order = trackOrder(userId, req.params.orderId);
    res.status(200).json(order);
  } catch (err) {
    sendCommerceError(res, err);
  }
}

// POST /api/orders/:orderId/cancel
export function cancelOrderHandler(
  req: Request<{ orderId: string }>,
  res: Response
): void {
  const userId = requireUserId(req, res);
  if (!userId) return;

  try {
    const order = cancelOrder(userId, req.params.orderId);
    res.status(200).json(order);
  } catch (err) {
    sendCommerceError(res, err);
  }
}

// POST /api/orders/:orderId/reorder
export function reorderOrderHandler(
  req: Request<{ orderId: string }>,
  res: Response
): void {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const body = req.body as unknown;
  let replaceCart = false;
  if (body !== undefined && body !== null) {
    if (typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({
        error: 'Invalid request body',
        message: 'Request body must be a JSON object.',
      });
      return;
    }
    const raw = (body as Record<string, unknown>).replaceCart;
    if (raw !== undefined && typeof raw !== 'boolean') {
      res.status(400).json({
        error: 'Invalid request body',
        message: '"replaceCart" must be a boolean.',
      });
      return;
    }
    replaceCart = Boolean(raw);
  }

  try {
    const result = reorderOrder(userId, req.params.orderId, { replaceCart });
    res.status(200).json(result);
  } catch (err) {
    sendCommerceError(res, err);
  }
}
