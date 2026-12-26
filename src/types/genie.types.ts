import type { Content } from '@google/genai';

export type ToolExecutionStatus = 'running' | 'success' | 'failed' | 'blocked';

export interface GenieToolCallTrace {
  id?: string;
  name: string;
  args: Record<string, unknown>;
  inputSummary?: string;
  status?: ToolExecutionStatus;
  ok: boolean;
  blockedByGuardrail?: boolean;
  durationMs?: number;
  result: unknown;
}

export type GenieStreamEvent =
  | { type: 'meta'; conversationId: string }
  | { type: 'status'; message: string }
  | {
      type: 'tool_start';
      toolCall: {
        id: string;
        name: string;
        args: Record<string, unknown>;
        inputSummary: string;
        status: 'running';
      };
    }
  | { type: 'tool_end'; toolCall: GenieToolCallTrace }
  | { type: 'done'; payload: GenieChatResponse }
  | { type: 'error'; error: string; message: string; statusCode?: number };

export interface DisplayChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  toolCalls?: GenieToolCallTrace[];
}

export interface PendingConfirmation {
  confirmationId: string;
  total: number;
  createdAtTurn: number;
  requiresHighValueConfirm: boolean;
  highValueAcknowledged: boolean;
  expiresAt: string;
}

export interface GenieConversation {
  id: string;
  userId: string;
  title: string;
  turnCount: number;
  contents: Content[];
  messages: DisplayChatMessage[];
  pendingConfirmation: PendingConfirmation | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserMemorySummary {
  userId: string;
  lastOrder?: {
    orderId: string;
    restaurantId: string;
    restaurantName: string;
    items: Array<{ dishId: string; name: string; quantity: number; unitPrice: number }>;
    total: number;
    orderedAt: string;
  };
  recentCuisines: string[];
  updatedAt: string;
}

export interface GenieTokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface GenieChatResponse {
  conversationId: string;
  reply: string;
  toolCalls: GenieToolCallTrace[];
  usage?: GenieTokenUsage;
  language?: 'en' | 'hinglish' | 'hi';
}
