import { Request, Response } from 'express';
import {
  addGroupItem,
  createGroupOrder,
  getGroupOrder,
  joinGroupOrder,
  listGroupsForUser,
  placeGroupOrder,
  removeGroupItem,
} from '../services/groupOrderService';
import { sendCommerceError } from '../utils/errors';

export function createGroupHandler(req: Request, res: Response): void {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized', message: 'Authentication required.' });
    return;
  }
  const { restaurantId, title } = (req.body ?? {}) as Record<string, unknown>;
  try {
    const group = createGroupOrder(
      req.user,
      typeof restaurantId === 'string' ? restaurantId : '',
      typeof title === 'string' ? title : undefined
    );
    res.status(201).json(group);
  } catch (err) {
    sendCommerceError(res, err);
  }
}

export function listGroupsHandler(req: Request, res: Response): void {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized', message: 'Authentication required.' });
    return;
  }
  const groups = listGroupsForUser(req.user.id);
  res.status(200).json({ count: groups.length, groups });
}

export function getGroupHandler(req: Request<{ groupId: string }>, res: Response): void {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized', message: 'Authentication required.' });
    return;
  }
  try {
    res.status(200).json(getGroupOrder(req.user.id, req.params.groupId));
  } catch (err) {
    sendCommerceError(res, err);
  }
}

export function joinGroupHandler(req: Request, res: Response): void {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized', message: 'Authentication required.' });
    return;
  }
  const { inviteCode } = (req.body ?? {}) as Record<string, unknown>;
  try {
    const group = joinGroupOrder(
      req.user,
      typeof inviteCode === 'string' ? inviteCode : ''
    );
    res.status(200).json(group);
  } catch (err) {
    sendCommerceError(res, err);
  }
}

export function addGroupItemHandler(
  req: Request<{ groupId: string }>,
  res: Response
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized', message: 'Authentication required.' });
    return;
  }
  const { dishId, quantity } = (req.body ?? {}) as Record<string, unknown>;
  try {
    const group = addGroupItem(
      req.user,
      req.params.groupId,
      typeof dishId === 'string' ? dishId : '',
      quantity
    );
    res.status(200).json(group);
  } catch (err) {
    sendCommerceError(res, err);
  }
}

export function removeGroupItemHandler(
  req: Request<{ groupId: string; itemId: string }>,
  res: Response
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized', message: 'Authentication required.' });
    return;
  }
  try {
    const group = removeGroupItem(req.user, req.params.groupId, req.params.itemId);
    res.status(200).json(group);
  } catch (err) {
    sendCommerceError(res, err);
  }
}

export function placeGroupOrderHandler(
  req: Request<{ groupId: string }>,
  res: Response
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized', message: 'Authentication required.' });
    return;
  }
  const { confirmed, highValueConfirmed } = (req.body ?? {}) as Record<string, unknown>;
  try {
    const result = placeGroupOrder(req.user, req.params.groupId, {
      confirmed,
      highValueConfirmed,
    });
    res.status(201).json(result);
  } catch (err) {
    sendCommerceError(res, err);
  }
}
