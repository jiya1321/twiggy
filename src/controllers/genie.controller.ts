import { Request, Response } from 'express';
import {
  deleteUserConversation,
  getUserConversation,
  getUserMemory,
  listUserConversations,
  runGenieChat,
} from '../services/genieService';
import { CommerceError, sendCommerceError } from '../utils/errors';

const BEARER_PATTERN = /^Bearer\s+(\S+)$/i;

function extractAuth(req: Request, res: Response): { token: string; userId: string } | null {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized', message: 'Authentication required.' });
    return null;
  }
  const match = req.headers.authorization?.trim().match(BEARER_PATTERN);
  if (!match) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Missing or invalid Authorization Bearer token.',
    });
    return null;
  }
  return { token: match[1], userId: req.user.id };
}

function validateChatBody(
  body: unknown
): { message: string; conversationId?: string } | { error: string; message: string } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return {
      error: 'Invalid request body',
      message: 'Request body must be a JSON object with a "message" field.',
    };
  }
  const { message, conversationId } = body as Record<string, unknown>;
  if (typeof message !== 'string' || message.trim().length === 0) {
    return {
      error: 'Invalid message',
      message: 'The "message" field must be a non-empty string.',
    };
  }
  if (conversationId !== undefined && typeof conversationId !== 'string') {
    return {
      error: 'Invalid conversation ID',
      message: 'The "conversationId" field must be a string when provided.',
    };
  }
  return { message, conversationId };
}

// POST /api/genie/chat
export async function genieChatHandler(req: Request, res: Response): Promise<void> {
  const auth = extractAuth(req, res);
  if (!auth || !req.user) return;

  const validated = validateChatBody(req.body);
  if ('error' in validated) {
    res.status(400).json(validated);
    return;
  }

  try {
    const result = await runGenieChat({
      user: req.user,
      bearerToken: auth.token,
      message: validated.message,
      conversationId: validated.conversationId,
    });
    res.status(200).json(result);
  } catch (err) {
    sendCommerceError(res, err);
  }
}

// POST /api/genie/chat/stream (Server-Sent Events with live MCP tool traces)
export async function genieChatStreamHandler(req: Request, res: Response): Promise<void> {
  const auth = extractAuth(req, res);
  if (!auth || !req.user) return;

  const validated = validateChatBody(req.body);
  if ('error' in validated) {
    res.status(400).json(validated);
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (event: unknown) => {
    if (res.writableEnded) return;
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  try {
    await runGenieChat({
      user: req.user,
      bearerToken: auth.token,
      message: validated.message,
      conversationId: validated.conversationId,
      onEvent: sendEvent,
    });
  } catch (err) {
    if (err instanceof CommerceError) {
      sendEvent({
        type: 'error',
        error: err.errorCode,
        message: err.message,
        statusCode: err.statusCode,
      });
    } else {
      console.error('Unexpected Genie SSE error:', err);
      sendEvent({
        type: 'error',
        error: 'Internal server error',
        message: 'An unexpected error occurred while streaming Genie response.',
        statusCode: 500,
      });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
}

// GET /api/genie/conversations
export function listConversationsHandler(req: Request, res: Response): void {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized', message: 'Authentication required.' });
    return;
  }
  const conversations = listUserConversations(req.user.id);
  res.status(200).json({ count: conversations.length, conversations });
}

// GET /api/genie/conversations/:id
export function getConversationHandler(req: Request<{ id: string }>, res: Response): void {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized', message: 'Authentication required.' });
    return;
  }
  try {
    const conv = getUserConversation(req.user.id, req.params.id);
    res.status(200).json({
      id: conv.id,
      title: conv.title,
      messages: conv.messages,
      createdAt: conv.createdAt,
      updatedAt: conv.updatedAt,
    });
  } catch (err) {
    sendCommerceError(res, err);
  }
}

// DELETE /api/genie/conversations/:id
export function deleteConversationHandler(
  req: Request<{ id: string }>,
  res: Response
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized', message: 'Authentication required.' });
    return;
  }
  try {
    deleteUserConversation(req.user, req.params.id);
    res.status(200).json({ ok: true, message: 'Conversation deleted.' });
  } catch (err) {
    sendCommerceError(res, err);
  }
}

// GET /api/genie/memory
export function getMemoryHandler(req: Request, res: Response): void {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized', message: 'Authentication required.' });
    return;
  }
  const memory = getUserMemory(req.user.id);
  res.status(200).json({
    profile: {
      name: req.user.name,
      city: req.user.city,
      diet: req.user.diet,
      allergens: req.user.allergens,
      budget: req.user.budget,
    },
    memory,
  });
}
