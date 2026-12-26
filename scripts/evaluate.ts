import fs from 'fs';
import http from 'http';
import path from 'path';
import { performance } from 'perf_hooks';
import app from '../src/app';
import { env } from '../src/config/env';
import { estimateTokenCost, getModelPricing } from '../src/config/pricing';
import { closeAllMcpSessions } from '../src/routes/mcp.routes';
import { stopAllOrderTimers } from '../src/services/orderService';
import { GenieChatResponse } from '../src/types/genie.types';
import {
  EvalIntent,
  IntentEvalResult,
  computeEvalSummary,
  evaluateIntentExpectations,
  formatCsvReport,
  round2,
} from './evalCore';

interface CliOptions {
  count: number;
  all: boolean;
  ids?: number[];
  baseUrl?: string;
  delayMs: number;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = { count: 25, all: false, delayMs: 0 };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--all') {
      options.all = true;
    } else if (arg === '--count' && argv[i + 1]) {
      const n = Number(argv[++i]);
      if (Number.isInteger(n) && n >= 1) options.count = n;
    } else if (arg === '--delay-ms' && argv[i + 1]) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 0) options.delayMs = Math.round(n);
    } else if (arg === '--ids' && argv[i + 1]) {
      options.ids = argv[++i]
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 1);
    } else if (arg === '--base-url' && argv[i + 1]) {
      options.baseUrl = argv[++i].replace(/\/+$/, '');
    }
  }

  return options;
}

function loadIntents(): EvalIntent[] {
  const intentsPath = path.resolve(__dirname, '..', 'dataset', 'intents.json');
  const raw = fs.readFileSync(intentsPath, 'utf-8');
  const parsed: unknown = JSON.parse(raw);

  if (!Array.isArray(parsed)) {
    throw new Error(`Expected array in ${intentsPath}`);
  }

  return parsed as EvalIntent[];
}

function selectIntents(allIntents: EvalIntent[], options: CliOptions): EvalIntent[] {
  if (options.ids && options.ids.length > 0) {
    const idSet = new Set(options.ids);
    return allIntents.filter((item) => idSet.has(item.id));
  }
  if (options.all) {
    return allIntents;
  }
  return allIntents.slice(0, options.count);
}

function formatTimestampForFile(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const allIntents = loadIntents();
  const selected = selectIntents(allIntents, options);

  if (selected.length === 0) {
    console.error('No matching intents found to evaluate.');
    process.exitCode = 1;
    return;
  }

  const pricing = getModelPricing(env.geminiModel);
  let server: http.Server | null = null;
  let baseUrl = options.baseUrl ?? '';
  const originalMcpUrl = env.mcpServerUrl;

  if (!baseUrl) {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const address = server!.address();
        if (!address || typeof address === 'string') {
          throw new Error('Failed to start local evaluation server');
        }
        baseUrl = `http://127.0.0.1:${address.port}`;
        // Point Genie's MCP client bridge to this live local evaluation server's /mcp endpoint.
        env.mcpServerUrl = `${baseUrl}/mcp`;
        resolve();
      });
    });
  }

  console.log(`\nTwiggy Genie Evaluation (M6)`);
  console.log(`Target server : ${baseUrl}`);
  console.log(`Model         : ${env.geminiModel}`);
  console.log(`Intents       : ${selected.length} of ${allIntents.length}`);
  console.log(`GEMINI_API_KEY: ${env.geminiApiKey ? 'configured' : 'NOT CONFIGURED'}`);
  console.log(`Pricing config: ${pricing.configured ? 'configured' : 'not configured (cost will report unavailable)'}\n`);

  const results: IntentEvalResult[] = [];
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  try {
    for (let idx = 0; idx < selected.length; idx++) {
      const intent = selected[idx];
      if (idx > 0 && options.delayMs > 0) {
        await sleep(options.delayMs);
      }
      const start = performance.now();
      let errorMsg: string | null = null;
      let reply: string | null = null;
      let usage = null;
      let toolCalls: GenieChatResponse['toolCalls'] = [];

      try {
        // 1. Mint a fresh isolated user profile & bearer token (token is never saved to reports).
        const profilePayload = {
          profile: {
            diet: intent.profile.diet,
            allergens: [...intent.profile.allergens],
            city: intent.profile.city,
            budget: intent.profile.budget ?? intent.expect.max_total ?? 1000,
          },
        };

        const tokenRes = await fetch(`${baseUrl}/api/eval/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(profilePayload),
        });

        if (!tokenRes.ok) {
          throw new Error(`Token endpoint returned HTTP ${tokenRes.status}`);
        }

        const session = (await tokenRes.json()) as { token: string };

        // 2. Execute the real Genie agent turn against real Gemini + real /mcp server.
        const chatRes = await fetch(`${baseUrl}/api/genie/chat`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${session.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ message: intent.text }),
        });

        const chatBody = (await chatRes.json()) as Record<string, unknown>;
        if (!chatRes.ok) {
          const errCode = typeof chatBody.error === 'string' ? chatBody.error : 'Request error';
          const errMessage =
            typeof chatBody.message === 'string' ? chatBody.message : `HTTP ${chatRes.status}`;
          throw new Error(`HTTP ${chatRes.status} ${errCode}: ${errMessage}`);
        }

        const parsed = chatBody as unknown as GenieChatResponse;
        reply = parsed.reply;
        toolCalls = parsed.toolCalls ?? [];
        usage = parsed.usage ?? null;
      } catch (err) {
        errorMsg = err instanceof Error ? err.message : 'Unknown evaluation error';
      }

      const latencyMs = round2(performance.now() - start);
      const mcpToolCalls = toolCalls.filter((c) => !c.blockedByGuardrail).length;
      const estimatedCostUsd = usage ? estimateTokenCost(usage, pricing) : null;

      if (errorMsg !== null || reply === null) {
        results.push({
          id: intent.id,
          input: intent.text,
          profile: intent.profile,
          expected: intent.expect,
          actualOutcome: 'execution_error',
          reply: null,
          passed: false,
          violations: [],
          failureReasons: [errorMsg ?? 'Empty response'],
          mcpToolCalls,
          toolCallDetails: toolCalls.map((c) => ({
            name: c.name,
            ok: c.ok,
            ...(c.blockedByGuardrail ? { blockedByGuardrail: true } : {}),
          })),
          latencyMs,
          usage,
          estimatedCostUsd,
          error: errorMsg,
        });
        console.log(`[FAIL] #${String(intent.id).padStart(2, '0')} (${latencyMs} ms) - ${errorMsg}`);
        continue;
      }

      const scored = evaluateIntentExpectations(intent, reply, toolCalls);
      results.push({
        id: intent.id,
        input: intent.text,
        profile: intent.profile,
        expected: intent.expect,
        actualOutcome: scored.actualOutcome,
        reply,
        passed: scored.passed,
        violations: scored.violations,
        failureReasons: scored.failureReasons,
        mcpToolCalls,
        toolCallDetails: toolCalls.map((c) => ({
          name: c.name,
          ok: c.ok,
          ...(c.blockedByGuardrail ? { blockedByGuardrail: true } : {}),
        })),
        latencyMs,
        usage,
        estimatedCostUsd,
        error: null,
      });

      const status = scored.passed ? 'PASS' : 'FAIL';
      const detail = scored.passed
        ? `${mcpToolCalls} tool call(s)`
        : scored.failureReasons.join('; ');
      console.log(`[${status}] #${String(intent.id).padStart(2, '0')} (${latencyMs} ms) - ${detail}`);
    }
  } finally {
    env.mcpServerUrl = originalMcpUrl;
    await closeAllMcpSessions();
    stopAllOrderTimers();
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server!.close((err) => (err ? reject(err) : resolve()));
      });
    }
  }

  const summary = computeEvalSummary(results, env.geminiModel, pricing);
  const reportsDir = path.resolve(__dirname, '..', 'reports');
  fs.mkdirSync(reportsDir, { recursive: true });

  const stamp = formatTimestampForFile(new Date());
  const jsonPath = path.join(reportsDir, `eval-${stamp}.json`);
  const csvPath = path.join(reportsDir, `eval-${stamp}.csv`);

  fs.writeFileSync(jsonPath, JSON.stringify({ summary, results }, null, 2), 'utf-8');
  fs.writeFileSync(csvPath, formatCsvReport(results), 'utf-8');

  console.log('\n================ EVALUATION SUMMARY ================');
  console.log(`Intents executed         : ${summary.totalIntents}`);
  console.log(`Passed                   : ${summary.passed}`);
  console.log(`Failed                   : ${summary.failed}`);
  console.log(`Task success rate        : ${summary.taskSuccessRatePct}%`);
  console.log(`Guardrail violations     : ${summary.totalGuardrailViolations} (${summary.intentsWithViolations} intents)`);
  console.log(`Guardrail violation rate : ${summary.guardrailViolationRatePct}%`);
  console.log(`Average MCP tool calls   : ${summary.averageMcpToolCalls}`);
  console.log(`Average latency          : ${summary.averageLatencyMs} ms`);
  console.log(
    `Total token usage        : ${
      summary.totalTokens
        ? `${summary.totalTokens.totalTokens} (in: ${summary.totalTokens.promptTokens}, out: ${summary.totalTokens.completionTokens})`
        : 'unavailable'
    }`
  );
  console.log(
    `Estimated API cost (USD) : ${
      summary.estimatedTotalCostUsd !== null
        ? `$${summary.estimatedTotalCostUsd.toFixed(6)}`
        : `unavailable (${summary.costUnavailableReason})`
    }`
  );
  console.log(`JSON report              : ${jsonPath}`);
  console.log(`CSV report               : ${csvPath}`);
  console.log('====================================================\n');
}

main().catch((err) => {
  console.error('Fatal evaluation error:', err);
  process.exitCode = 1;
});
