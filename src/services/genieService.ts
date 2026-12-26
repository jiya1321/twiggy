import crypto from 'crypto';
import { performance } from 'perf_hooks';
import {
  Content,
  FunctionCall,
  FunctionDeclaration,
  GoogleGenAI,
  Part,
} from '@google/genai';
import { env } from '../config/env';
import { Order } from '../types/commerce.types';
import {
  DisplayChatMessage,
  GenieChatResponse,
  GenieConversation,
  GenieStreamEvent,
  GenieTokenUsage,
  GenieToolCallTrace,
  UserMemorySummary,
} from '../types/genie.types';
import { User } from '../types/user.types';
import { CommerceError } from '../utils/errors';
import {
  loadConversationStore,
  saveConversationStore,
} from './conversationStore';
import {
  buildSystemInstruction,
  checkAddToCartGuardrail,
  checkPlaceOrderGuardrail,
  detectUserLanguage,
} from './genieGuardrails';
import { Dish } from '../types/dataset.types';
import {
  filterDishesForUser,
  sanitizeToolPayloadForLlm,
} from './safetyGuardrails';
import { connectMcpBridge } from './mcpClientBridge';

const MAX_TOOL_ROUNDS = 8;

const conversationsById = new Map<string, GenieConversation>();
const memoriesByUserId = new Map<string, UserMemorySummary>();

function hydrateConversations(): void {
  conversationsById.clear();
  memoriesByUserId.clear();
  const data = loadConversationStore();
  for (const [id, conv] of Object.entries(data.conversations)) {
    if (!conv || typeof conv !== 'object') continue;
    conversationsById.set(id, {
      ...conv,
      contents: Array.isArray(conv.contents) ? conv.contents : [],
      messages: Array.isArray(conv.messages) ? conv.messages : [],
    });
  }
  for (const [uid, mem] of Object.entries(data.memories)) {
    if (!mem || typeof mem !== 'object') continue;
    memoriesByUserId.set(uid, mem);
  }
}

function persistConversations(): void {
  const conversations: Record<string, GenieConversation> = {};
  const memories: Record<string, UserMemorySummary> = {};

  for (const [id, conv] of conversationsById.entries()) {
    conversations[id] = conv;
  }
  for (const [uid, mem] of memoriesByUserId.entries()) {
    memories[uid] = mem;
  }
  saveConversationStore({ version: 1, conversations, memories });
}

hydrateConversations();

export function reloadConversationStoreFromDisk(): void {
  hydrateConversations();
}

function shouldPersistForUser(user: User): boolean {
  // Always persist when a custom CONVERSATION_STORE_PATH is set (tests), or for registered email users.
  return Boolean(process.env.CONVERSATION_STORE_PATH?.trim() || user.email);
}

function summarizeToolInput(name: string, args: Record<string, unknown>): string {
  const entries = Object.entries(args);
  if (entries.length === 0) {
    return name === 'view_cart'
      ? 'Read current cart'
      : name === 'preview_order'
        ? 'Preview current cart'
        : 'No inputs';
  }
  return entries
    .map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
    .join(', ');
}

export function getUserMemory(userId: string): UserMemorySummary | null {
  return memoriesByUserId.get(userId) ?? null;
}

export function recordUserLastOrder(user: User, order: Order): void {
  const existing = memoriesByUserId.get(user.id);
  const next: UserMemorySummary = {
    userId: user.id,
    lastOrder: {
      orderId: order.order_id,
      restaurantId: order.restaurant.id,
      restaurantName: order.restaurant.name,
      items: order.items.map((item) => ({
        dishId: item.dish_id,
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unit_price,
      })),
      total: order.total,
      orderedAt: order.created_at,
    },
    recentCuisines: existing
      ? Array.from(new Set([order.restaurant.cuisine, ...existing.recentCuisines])).slice(0, 5)
      : [order.restaurant.cuisine],
    updatedAt: new Date().toISOString(),
  };

  memoriesByUserId.set(user.id, next);
  if (shouldPersistForUser(user)) {
    persistConversations();
  }
}

function recordRecentCuisine(user: User, cuisine: unknown): void {
  if (typeof cuisine !== 'string' || !cuisine.trim()) return;
  const clean = cuisine.trim();
  const existing = memoriesByUserId.get(user.id);
  const nextList = Array.from(
    new Set([clean, ...(existing?.recentCuisines ?? [])])
  ).slice(0, 5);
  memoriesByUserId.set(user.id, {
    userId: user.id,
    lastOrder: existing?.lastOrder,
    recentCuisines: nextList,
    updatedAt: new Date().toISOString(),
  });
}

export interface ConversationSummary {
  id: string;
  title: string;
  messageCount: number;
  updatedAt: string;
  createdAt: string;
}

export function listUserConversations(userId: string): ConversationSummary[] {
  const list: ConversationSummary[] = [];
  for (const conv of conversationsById.values()) {
    if (conv.userId === userId) {
      list.push({
        id: conv.id,
        title: conv.title || 'New conversation',
        messageCount: conv.messages.length,
        updatedAt: conv.updatedAt,
        createdAt: conv.createdAt,
      });
    }
  }
  return list.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

export function getUserConversation(
  userId: string,
  conversationId: string
): GenieConversation {
  const existing = conversationsById.get(conversationId.trim());
  if (!existing) {
    throw new CommerceError(
      404,
      'Conversation not found',
      `No conversation found with id "${conversationId}".`
    );
  }
  if (existing.userId !== userId) {
    throw new CommerceError(
      403,
      'Forbidden',
      'You do not have permission to access this conversation.'
    );
  }
  return existing;
}

export function deleteUserConversation(user: User, conversationId: string): void {
  const conv = getUserConversation(user.id, conversationId);
  conversationsById.delete(conv.id);
  if (shouldPersistForUser(user)) {
    persistConversations();
  }
}

export interface GeminiGenerateInput {
  model: string;
  contents: Content[];
  systemInstruction: string;
  functionDeclarations: FunctionDeclaration[];
}

export interface GeminiGenerateOutput {
  content?: Content;
  functionCalls?: FunctionCall[];
  text?: string;
  usage?: GenieTokenUsage;
}

export type GeminiGenerateFn = (
  input: GeminiGenerateInput
) => Promise<GeminiGenerateOutput>;

export interface GenieChatOptions {
  user: User;
  bearerToken: string;
  message: string;
  conversationId?: string;
  onEvent?: (event: GenieStreamEvent) => void;
}

export interface GenieDependencies {
  generateContent?: GeminiGenerateFn;
  mcpUrl?: string;
}

function createDefaultGeminiGenerator(apiKey: string): GeminiGenerateFn {
  const ai = new GoogleGenAI({ apiKey });

  return async (input: GeminiGenerateInput): Promise<GeminiGenerateOutput> => {
    try {
      const response = await ai.models.generateContent({
        model: input.model,
        contents: input.contents,
        config: {
          systemInstruction: input.systemInstruction,
          tools: [
            {
              functionDeclarations: input.functionDeclarations,
            },
          ],
        },
      });

      const meta = response.usageMetadata;
      const usage: GenieTokenUsage | undefined = meta
        ? {
            promptTokens: meta.promptTokenCount ?? 0,
            completionTokens: meta.candidatesTokenCount ?? 0,
            totalTokens: meta.totalTokenCount ?? 0,
          }
        : undefined;

      return {
        content: response.candidates?.[0]?.content,
        functionCalls: response.functionCalls,
        text: response.text,
        usage,
      };
    } catch {
      throw new CommerceError(
        502,
        'AI service error',
        'Failed to generate a response from Gemini. Verify GEMINI_API_KEY and network connectivity.'
      );
    }
  };
}

function getOrCreateConversation(
  userId: string,
  firstMessage: string,
  conversationId?: string
): GenieConversation {
  if (conversationId !== undefined) {
    const cleanId = conversationId.trim();
    if (!cleanId) {
      throw new CommerceError(
        400,
        'Invalid conversation ID',
        'conversationId must be a non-empty string when provided.'
      );
    }
    return getUserConversation(userId, cleanId);
  }

  const now = new Date().toISOString();
  const created: GenieConversation = {
    id: `CONV-${crypto.randomUUID()}`,
    userId,
    title: firstMessage.slice(0, 48),
    turnCount: 0,
    contents: [],
    messages: [],
    pendingConfirmation: null,
    createdAt: now,
    updatedAt: now,
  };
  conversationsById.set(created.id, created);
  return created;
}

export function getConversationById(
  userId: string,
  conversationId: string
): GenieConversation | undefined {
  const existing = conversationsById.get(conversationId);
  if (!existing || existing.userId !== userId) {
    return undefined;
  }
  return existing;
}

export async function runGenieChat(
  options: GenieChatOptions,
  deps: GenieDependencies = {}
): Promise<GenieChatResponse> {
  const cleanMessage = typeof options.message === 'string' ? options.message.trim() : '';
  if (!cleanMessage) {
    throw new CommerceError(
      400,
      'Invalid message',
      'The "message" field must be a non-empty string.'
    );
  }

  let generateContent = deps.generateContent;
  if (!generateContent) {
    if (!env.geminiApiKey) {
      throw new CommerceError(
        503,
        'Configuration error',
        'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY to your .env file to enable Genie chat.'
      );
    }
    generateContent = createDefaultGeminiGenerator(env.geminiApiKey);
  }

  const isNewConversation = options.conversationId === undefined;
  const conversation = getOrCreateConversation(
    options.user.id,
    cleanMessage,
    options.conversationId
  );
  const emit = options.onEvent;
  emit?.({ type: 'meta', conversationId: conversation.id });

  // Snapshot history so failed Gemini/MCP calls leave memory intact.
  const previousContentsLength = conversation.contents.length;
  const previousMessagesLength = conversation.messages.length;
  const previousTurnCount = conversation.turnCount;
  const previousPending = conversation.pendingConfirmation
    ? { ...conversation.pendingConfirmation }
    : null;

  const toolCalls: GenieToolCallTrace[] = [];
  const mcpUrl = deps.mcpUrl ?? env.mcpServerUrl;
  const bridge = await connectMcpBridge(mcpUrl, options.bearerToken);

  try {
    const currentTurn = conversation.turnCount + 1;
    conversation.turnCount = currentTurn;
    const detectedLanguage = detectUserLanguage(cleanMessage);

    const userMsgTime = new Date().toISOString();
    conversation.contents.push({
      role: 'user',
      parts: [{ text: cleanMessage }],
    });
    const userDisplayMsg: DisplayChatMessage = {
      id: `msg-${crypto.randomUUID()}`,
      role: 'user',
      text: cleanMessage,
      timestamp: userMsgTime,
    };
    conversation.messages.push(userDisplayMsg);

    const systemInstruction = buildSystemInstruction(
      options.user,
      getUserMemory(options.user.id),
      detectedLanguage
    );

    let finalReply = '';
    let hasUsage = false;
    const totalUsage: GenieTokenUsage = {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    };

    emit?.({ type: 'status', message: 'Thinking...' });

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const llmOutput = await generateContent({
        model: env.geminiModel,
        contents: conversation.contents,
        systemInstruction,
        functionDeclarations: bridge.declarations,
      });

      if (llmOutput.usage) {
        hasUsage = true;
        totalUsage.promptTokens += llmOutput.usage.promptTokens;
        totalUsage.completionTokens += llmOutput.usage.completionTokens;
        totalUsage.totalTokens += llmOutput.usage.totalTokens;
      }

      const requestedCalls = llmOutput.functionCalls ?? [];

      if (requestedCalls.length === 0) {
        finalReply =
          llmOutput.text?.trim() ||
          'I processed your request, though I did not have a text response to share.';

        const finalModelContent: Content = llmOutput.content ?? {
          role: 'model',
          parts: [{ text: finalReply }],
        };
        conversation.contents.push(finalModelContent);
        break;
      }

      const modelTurn: Content = llmOutput.content ?? {
        role: 'model',
        parts: requestedCalls.map((fc) => ({ functionCall: fc })),
      };
      conversation.contents.push(modelTurn);

      const responseParts: Part[] = [];

      for (const call of requestedCalls) {
        const callId = `tc-${crypto.randomUUID().slice(0, 8)}`;
        const name = call.name ?? '';
        const args =
          call.args && typeof call.args === 'object' && !Array.isArray(call.args)
            ? (call.args as Record<string, unknown>)
            : {};

        // Strip rogue client-supplied fields if the model ever attempts them.
        const sanitizedArgs: Record<string, unknown> = { ...args };
        delete sanitizedArgs.userId;
        delete sanitizedArgs.price;
        delete sanitizedArgs.unit_price;
        delete sanitizedArgs.total;

        const inputSummary = summarizeToolInput(name, sanitizedArgs);
        const startMs = performance.now();

        emit?.({
          type: 'tool_start',
          toolCall: {
            id: callId,
            name,
            args: sanitizedArgs,
            inputSummary,
            status: 'running',
          },
        });

        // Authoritative backend guardrails before calling MCP.
        if (name === 'add_to_cart') {
          const decision = checkAddToCartGuardrail(options.user, sanitizedArgs.dishId);
          if (!decision.allowed) {
            const blockedPayload = {
              ok: false,
              error: decision.errorCode,
              message: decision.message,
            };
            const trace: GenieToolCallTrace = {
              id: callId,
              name,
              args: sanitizedArgs,
              inputSummary,
              status: 'blocked',
              ok: false,
              blockedByGuardrail: true,
              durationMs: Math.round((performance.now() - startMs) * 100) / 100,
              result: blockedPayload,
            };
            toolCalls.push(trace);
            emit?.({ type: 'tool_end', toolCall: trace });
            responseParts.push({ functionResponse: { name, response: blockedPayload } });
            continue;
          }
        }

        if (name === 'place_order') {
          const decision = checkPlaceOrderGuardrail(
            conversation.pendingConfirmation,
            sanitizedArgs.confirmationId,
            currentTurn,
            cleanMessage
          );
          if (!decision.allowed) {
            if (decision.markHighValueAcknowledged && conversation.pendingConfirmation) {
              conversation.pendingConfirmation.highValueAcknowledged = true;
            }
            const blockedPayload = {
              ok: false,
              error: decision.errorCode,
              message: decision.message,
            };
            const trace: GenieToolCallTrace = {
              id: callId,
              name,
              args: sanitizedArgs,
              inputSummary,
              status: 'blocked',
              ok: false,
              blockedByGuardrail: true,
              durationMs: Math.round((performance.now() - startMs) * 100) / 100,
              result: blockedPayload,
            };
            toolCalls.push(trace);
            emit?.({ type: 'tool_end', toolCall: trace });
            responseParts.push({ functionResponse: { name, response: blockedPayload } });
            continue;
          }
        }

        // Execute the real MCP tool call over Streamable HTTP.
        const mcpResult = await bridge.callTool(name, sanitizedArgs);
        const durationMs = Math.round((performance.now() - startMs) * 100) / 100;
        const structured =
          mcpResult.structuredContent && typeof mcpResult.structuredContent === 'object'
            ? (mcpResult.structuredContent as Record<string, unknown>)
            : undefined;
        const ok = mcpResult.isError !== true;

        let payload: Record<string, unknown> = structured ?? {
          ok,
          content: mcpResult.content,
        };

        // Defense-in-depth: strictly filter get_menu dishes against the user's live
        // diet & allergen profile before sending to Gemini or returning to the frontend.
        if (ok && name === 'get_menu' && Array.isArray(payload.dishes)) {
          const safeDishes = filterDishesForUser(payload.dishes as Dish[], options.user);
          payload = {
            ...payload,
            count: safeDishes.length,
            dishes: safeDishes,
            filteredForDiet: options.user.diet,
            ...(safeDishes.length === 0
              ? {
                  note: `No matching dishes were found for your ${options.user.diet} and allergy preferences.`,
                }
              : {}),
          };
        }

        // Keep confirmation state & user memory synchronized with real MCP results.
        if (ok && name === 'search_restaurants') {
          recordRecentCuisine(options.user, sanitizedArgs.cuisine);
        } else if (ok && name === 'add_to_cart') {
          conversation.pendingConfirmation = null;
        } else if (ok && name === 'preview_order' && structured) {
          const confirmationId =
            typeof structured.confirmationId === 'string'
              ? structured.confirmationId
              : undefined;
          const preview = structured.preview as
            | { total?: number; expires_at?: string }
            | undefined;

          if (confirmationId && typeof preview?.total === 'number' && preview.expires_at) {
            conversation.pendingConfirmation = {
              confirmationId,
              total: preview.total,
              createdAtTurn: currentTurn,
              requiresHighValueConfirm:
                preview.total > env.highValueConfirmThreshold,
              highValueAcknowledged: false,
              expiresAt: preview.expires_at,
            };
          }
        } else if (ok && name === 'place_order') {
          conversation.pendingConfirmation = null;
          const placedOrder = structured?.order as Order | undefined;
          if (placedOrder && placedOrder.order_id) {
            recordUserLastOrder(options.user, placedOrder);
          }
        }

        const trace: GenieToolCallTrace = {
          id: callId,
          name,
          args: sanitizedArgs,
          inputSummary,
          status: ok ? 'success' : 'failed',
          ok,
          durationMs,
          result: payload,
        };
        toolCalls.push(trace);
        console.log(
          `[MCP] ${name} -> ${trace.status} (${durationMs}ms) | ${inputSummary}`
        );
        emit?.({ type: 'tool_end', toolCall: trace });

        // Sanitize & delimit untrusted dataset text before sending to Gemini.
        const safePayloadForLlm = sanitizeToolPayloadForLlm(payload) as Record<
          string,
          unknown
        >;
        responseParts.push({
          functionResponse: {
            name,
            response: safePayloadForLlm,
          },
        });
      }

      conversation.contents.push({
        role: 'user',
        parts: responseParts,
      });
    }

    if (!finalReply) {
      finalReply =
        'I reached the maximum tool-call steps for this turn. Please rephrase or ask me to continue.';
    }

    const now = new Date().toISOString();
    conversation.messages.push({
      id: `msg-${crypto.randomUUID()}`,
      role: 'assistant',
      text: finalReply,
      timestamp: now,
      toolCalls,
    });
    conversation.updatedAt = now;

    if (shouldPersistForUser(options.user)) {
      persistConversations();
    }

    const response: GenieChatResponse = {
      conversationId: conversation.id,
      reply: finalReply,
      toolCalls,
      language: detectedLanguage,
      ...(hasUsage ? { usage: totalUsage } : {}),
    };
    emit?.({ type: 'done', payload: response });
    return response;
  } catch (err) {
    conversation.contents.length = previousContentsLength;
    conversation.messages.length = previousMessagesLength;
    conversation.turnCount = previousTurnCount;
    conversation.pendingConfirmation = previousPending;
    if (isNewConversation) {
      conversationsById.delete(conversation.id);
    }
    throw err;
  } finally {
    await bridge.close();
  }
}
