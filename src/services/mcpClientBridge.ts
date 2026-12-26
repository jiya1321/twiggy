import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { FunctionDeclaration } from '@google/genai';
import { CommerceError } from '../utils/errors';

export interface McpToolBridge {
  declarations: FunctionDeclaration[];
  callTool(name: string, args: Record<string, unknown>): Promise<CallToolResult>;
  close(): Promise<void>;
}

function toFunctionDeclaration(tool: {
  name: string;
  description?: string;
  inputSchema?: unknown;
}): FunctionDeclaration {
  let cleanSchema: Record<string, unknown> | undefined;

  if (
    tool.inputSchema &&
    typeof tool.inputSchema === 'object' &&
    !Array.isArray(tool.inputSchema)
  ) {
    // Strip $schema metadata for clean Gemini compatibility.
    const { $schema: _ignored, ...rest } = tool.inputSchema as Record<string, unknown>;
    cleanSchema = rest;
  }

  return {
    name: tool.name,
    description: tool.description ?? '',
    parametersJsonSchema: cleanSchema,
  };
}

/**
 * Connects a real MCP SDK Streamable HTTP client to the Twiggy Genie /mcp endpoint
 * using the authenticated user's Bearer token.
 */
export async function connectMcpBridge(
  mcpUrl: string,
  bearerToken: string
): Promise<McpToolBridge> {
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    },
  });

  const client = new Client({
    name: 'twiggy-genie-agent',
    version: '1.0.0',
  });

  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    const declarations = tools.map(toFunctionDeclaration);

    return {
      declarations,
      async callTool(name: string, args: Record<string, unknown>): Promise<CallToolResult> {
        const result = await client.callTool({
          name,
          arguments: args,
        });
        return result as CallToolResult;
      },
      async close(): Promise<void> {
        try {
          await transport.terminateSession();
        } catch {
          // Session may already be closed.
        }
        try {
          await client.close();
        } catch {
          // Ignore close errors during cleanup.
        }
      },
    };
  } catch (err) {
    try {
      await client.close();
    } catch {
      // Ignore cleanup error.
    }
    throw new CommerceError(
      503,
      'MCP connection error',
      'Unable to connect to the Twiggy Genie MCP server. Ensure the server is running and reachable.'
    );
  }
}
