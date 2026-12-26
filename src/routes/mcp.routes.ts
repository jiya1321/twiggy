import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { requireAuth } from '../middleware/auth.middleware';
import { createUserMcpServer } from '../mcp/mcpServer';

interface McpSession {
  userId: string;
  server: McpServer;
  transport: StreamableHTTPServerTransport;
}

// Each MCP session is bound to the exact authenticated user ID that initialized it.
const sessions = new Map<string, McpSession>();

function getSessionIdHeader(req: Request): string | undefined {
  const value = req.headers['mcp-session-id'];
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  return undefined;
}

function sendJsonRpcError(
  res: Response,
  statusCode: number,
  code: number,
  message: string
): void {
  res.status(statusCode).json({
    jsonrpc: '2.0',
    error: { code, message },
    id: null,
  });
}

export async function closeAllMcpSessions(): Promise<void> {
  const entries = Array.from(sessions.values());
  sessions.clear();
  for (const session of entries) {
    try {
      await session.transport.close();
      await session.server.close();
    } catch {
      // Ignore cleanup errors during shutdown.
    }
  }
}

const router = Router();

// Every MCP request (POST, GET, DELETE) requires valid Bearer token authentication.
router.use(requireAuth);

// POST /mcp - initialize a new session or handle JSON-RPC tool/list requests
router.post('/', async (req: Request, res: Response) => {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Authentication required.',
    });
    return;
  }

  const sessionId = getSessionIdHeader(req);

  try {
    if (sessionId) {
      const existing = sessions.get(sessionId);
      if (!existing) {
        sendJsonRpcError(res, 404, -32001, 'MCP session not found.');
        return;
      }

      // Enforce strict user isolation across MCP sessions.
      if (existing.userId !== userId) {
        sendJsonRpcError(
          res,
          403,
          -32003,
          'Forbidden: this MCP session belongs to another user.'
        );
        return;
      }

      await existing.transport.handleRequest(req, res, req.body);
      return;
    }

    // No session ID provided: only allow MCP initialize requests to create a new session.
    if (!isInitializeRequest(req.body)) {
      sendJsonRpcError(
        res,
        400,
        -32000,
        'Bad Request: No valid Mcp-Session-Id header provided for non-initialize request.'
      );
      return;
    }

    const server = createUserMcpServer(userId);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => crypto.randomUUID(),
      onsessioninitialized: (newSessionId: string) => {
        sessions.set(newSessionId, { userId, server, transport });
      },
    });

    transport.onclose = () => {
      if (transport.sessionId) {
        sessions.delete(transport.sessionId);
      }
    };

    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('MCP POST error:', err);
    if (!res.headersSent) {
      sendJsonRpcError(res, 500, -32603, 'Internal MCP server error.');
    }
  }
});

// GET /mcp - SSE stream for server-to-client notifications
router.get('/', async (req: Request, res: Response) => {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ error: 'Unauthorized', message: 'Authentication required.' });
    return;
  }

  const sessionId = getSessionIdHeader(req);
  if (!sessionId) {
    sendJsonRpcError(res, 400, -32000, 'Bad Request: Missing Mcp-Session-Id header.');
    return;
  }

  const existing = sessions.get(sessionId);
  if (!existing) {
    sendJsonRpcError(res, 404, -32001, 'MCP session not found.');
    return;
  }

  if (existing.userId !== userId) {
    sendJsonRpcError(
      res,
      403,
      -32003,
      'Forbidden: this MCP session belongs to another user.'
    );
    return;
  }

  try {
    await existing.transport.handleRequest(req, res);
  } catch (err) {
    console.error('MCP GET error:', err);
    if (!res.headersSent) {
      sendJsonRpcError(res, 500, -32603, 'Internal MCP server error.');
    }
  }
});

// DELETE /mcp - terminate an existing MCP session
router.delete('/', async (req: Request, res: Response) => {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ error: 'Unauthorized', message: 'Authentication required.' });
    return;
  }

  const sessionId = getSessionIdHeader(req);
  if (!sessionId) {
    sendJsonRpcError(res, 400, -32000, 'Bad Request: Missing Mcp-Session-Id header.');
    return;
  }

  const existing = sessions.get(sessionId);
  if (!existing) {
    sendJsonRpcError(res, 404, -32001, 'MCP session not found.');
    return;
  }

  if (existing.userId !== userId) {
    sendJsonRpcError(
      res,
      403,
      -32003,
      'Forbidden: this MCP session belongs to another user.'
    );
    return;
  }

  try {
    await existing.transport.handleRequest(req, res);
  } catch (err) {
    console.error('MCP DELETE error:', err);
    if (!res.headersSent) {
      sendJsonRpcError(res, 500, -32603, 'Internal MCP server error.');
    }
  }
});

export default router;
