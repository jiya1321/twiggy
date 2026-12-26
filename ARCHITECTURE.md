# Twiggy Genie — System Architecture

Twiggy Genie is a full-stack AI food-ordering application built for **India Open AI Round 2**. It connects a **React + TypeScript + Vite** customer-facing frontend to a **Node.js + Express 5 + TypeScript** backend that exposes REST commerce APIs, a remote **MCP (Model Context Protocol) Streamable HTTP server** at `/mcp`, and a **Gemini AI agent** that strictly operates through those same authenticated MCP tools.

---

## High-Level Architecture

```text
┌──────────────────────────────────────────────────────────────────────┐
│                     Frontend (React + Vite + Tailwind)               │
│  Login / Signup → Profile Setup → Home / Genie Chat                  │
│  Explore Restaurants · Menu · Cart · Order Preview · My Orders       │
│  Group Ordering · Weather Suggestions · Voice (STT + TTS)            │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ Same-origin HTTP + SSE (/api/*)
                                │ Authorization: Bearer <token>
┌───────────────────────────────▼──────────────────────────────────────┐
│                 Express 5 Unified Server (src/app.ts)                │
│  - Serves built frontend (frontend/dist) to HTML browsers at /       │
│  - Returns JSON health-check to API clients at / and /api/health     │
│  - Hosts REST APIs (/api/*) and Remote MCP Server (/mcp)             │
└───────┬──────────────────────────┬──────────────────────────┬────────┘
        │                          │                          │
        ▼                          ▼                          ▼
┌────────────────┐       ┌──────────────────┐       ┌──────────────────┐
│  Auth & Store  │       │  Commerce Layer  │       │ Remote MCP (/mcp)│
│ authService.ts │       │ datasetService   │       │ Streamable HTTP  │
│ bcryptjs       │       │ cartService      │       │ 8 exact tools    │
│ SHA-256 tokens │       │ orderService     │       │ Per-user bound   │
│ data/auth-     │       │ etaService       │       │ mcpServer.ts     │
│   store.json   │       │ groupOrderService│       │ mcp.routes.ts    │
└────────────────┘       └────────┬─────────┘       └────────▲─────────┘
                                  │                          │
                         ┌────────▼─────────┐                │ Real MCP
                         │ Safety Guardrails│                │ Client
                         │safetyGuardrails  │                │ Calls
                         │ Diet · Allergens │       ┌────────┴─────────┐
                         │ ₹2,000 HVC rule  │       │ Gemini Agent     │
                         │ Prompt injection │       │ genieService.ts  │
                         └──────────────────┘       │ @google/genai    │
                                                    │ data/conversa-   │
                                                    │   tions.json     │
                                                    └──────────────────┘
```

In production and single-link local mode, Express serves both the built frontend (`frontend/dist`) and all API/MCP routes from a single public origin (default `http://localhost:5000/`).

---

## 1. Frontend & Backend Architecture

### Frontend (`frontend/src/`)
- **Onboarding & Auth:** `AuthScreen.tsx`, `ProfileSetupScreen.tsx` (step-by-step onboarding for name, city, optional delivery address, diet, allergies, budget), `ProfileView.tsx`.
- **Genie Chat:** `ChatView.tsx` (English, Hindi, Hinglish), `ChatResultCards.tsx` (profile-filtered restaurant/dish cards with real Add to Cart buttons), `useVoice.ts` + `MessageAudioControls.tsx` (Web Speech API STT + ChatGPT-style TTS `Listen`/`Pause`/`Resume`/`Stop` + separate `Auto-read replies` toggle).
- **Commerce Views:** `RestaurantExplorerView.tsx`, `MenuView.tsx` (authenticated filtered menu), `CartSidebar.tsx`, `OrderPreviewModal.tsx` (explicit confirmation + 2nd step for >₹2,000).
- **Orders & Bonuses:** `OrdersView.tsx` (`Active` / `Delivered` / `Cancelled` tabs), `OrderDetailsModal.tsx`, `OrderTimeline.tsx`, `CancelOrderModal.tsx`, `GroupOrderView.tsx`.
- **Customer Privacy:** Internal MCP tool names, payloads, latency numbers, and internal IDs (`user_id`, `confirmation_id`, `dish_id`, `restaurant_id`) are kept strictly on the backend and never exposed in the customer-facing UI.

### Backend (`src/`)
- `src/app.ts` — Express 5 configuration, CORS (`exposedHeaders: ['Mcp-Session-Id']`), JSON parsing, API/MCP mounting, static serving of `frontend/dist` for HTML requests, and SPA fallback for browser navigation outside `/api` and `/mcp`.
- `src/server.ts` — Starts the HTTP listener on `PORT` (default `5000`).
- `src/config/env.ts` — Centralized environment config with safe numeric parsing and dev vs production order-simulator defaults.

---

## 2. Commerce API & Dataset

- **Dataset (`dataset/`):**
  - `restaurants.json` — 120 unique restaurants (`R001`–`R120`) across 6 Indian cities and 8 cuisines.
  - `dishes.json` — 3,000 unique dishes (`D0001`–`D3000`), exactly 25 dishes per restaurant, preserving original IDs, `veg_type` (`veg` | `egg` | `nonveg`), `jain_friendly`, `allergens`, `spice_level`, `price`, `prep_minutes`, and `rating`.
  - `intents.json` — 40 sample evaluation intents for M6.
  - Loaded once and validated eagerly at startup by `src/services/datasetService.ts`.
- **ETA Calculation (`src/services/etaService.ts`):**
  - `total_minutes = prep_minutes + travel_minutes`.
  - When user `lat`/`lng` coordinates are provided, travel time uses Haversine distance with a `1.3×` urban road factor at `20 km/h` (minimum `5` min).
  - Without coordinates, falls back to configurable `DEFAULT_TRAVEL_MINUTES` (`15` min default).
- **Cart (`src/services/cartService.ts`):**
  - Strictly isolated per authenticated `user.id`.
  - Only stores `dishId -> quantity`; prices are always read live from the dataset (client prices are ignored).
  - Prevents mixing dishes from different restaurants unless the cart is cleared.
- **Order Lifecycle Simulator (`src/services/orderService.ts`):**
  - Exact API progression: `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (plus `CANCELLED`).
  - Strict forward-only `ALLOWED_NEXT_STATUS` map rejects backwards, skipped, terminal, or duplicate transitions.
  - Backend timers drive automatic progression independently of frontend refreshes; persisted in `data/orders.json` with startup recovery (`hydrateOrders` + wall-clock catch-up) and legacy status normalization.
  - Cancellation is permitted only in `PLACED`, `ACCEPTED`, or `PREPARING`, and immediately clears the order's timer.
  - `reorderOrder()` re-validates live availability, current prices, open/closed status, diet, and allergens, and never auto-places an order.
- **Group Ordering (`src/services/groupOrderService.ts`):**
  - Shareable invite code (`GRP-...`), participant tracking, combined totals, persisted in `data/group-orders.json`, owner-only final confirmation, and live participant diet/allergen re-validation on placement.

---

## 3. Remote MCP Streamable HTTP Server (`/mcp`)

Implemented in `src/mcp/mcpServer.ts` and `src/routes/mcp.routes.ts` using the official **`@modelcontextprotocol/sdk`** `StreamableHTTPServerTransport`.

- Every `POST`, `GET`, and `DELETE` request to `/mcp` requires a valid `Authorization: Bearer <token>` header validated via `authService`.
- Each MCP session binds strictly to the authenticated `user.id` — **no tool accepts `userId` or `price` as an input**.
- Session termination (`DELETE /mcp`) cleanly invalidates the session ID so it cannot be reused.
- Exposes all **8 required tools** reusing the commerce services directly:
  1. `search_restaurants` (filters by city, cuisine, diet, maxPrice, minRating, maxETA; enforces user diet & allergens)
  2. `get_menu` (returns only dishes compatible with the authenticated user's diet & allergen profile)
  3. `add_to_cart` (validates dish ID, quantity, restaurant match, diet & allergens)
  4. `view_cart`
  5. `preview_order` (returns itemized bill, ETA, expiring `confirmationId`, and `highValueConfirmationId` if total > ₹2,000)
  6. `place_order` (requires valid, unexpired, unused, user-owned `confirmationId` matching unchanged cart; requires `highValueConfirmationId` above ₹2,000)
  7. `track_order` (returns `orderId`, `status`, `items`, `total`, `restaurant`, `statusHistory`, `lastUpdated`, `canCancel`)
  8. `cancel_order` (enforces ownership and pre-`OUT_FOR_DELIVERY` rule)

---

## 4. Gemini Genie AI Agent

Implemented in `src/services/genieService.ts`, `src/services/genieGuardrails.ts`, and `src/services/mcpClientBridge.ts` using the official **`@google/genai`** SDK (default model `gemini-3.5-flash-lite`).

- Connects directly to the running `/mcp` server via `StreamableHTTPClientTransport` using the user's Bearer token — **all tool executions are real MCP calls**.
- **Endpoints:** `POST /api/genie/chat` and `POST /api/genie/chat/stream` (SSE events for internal progress/tool traces).
- **Persistent Memory (`data/conversations.json`):** Multi-turn history, last ordered items, and recent cuisines isolated per authenticated `user.id`.
- **Natural Language & Hinglish:** Detects English, Hindi (Devanagari), and Hinglish to mirror user language style naturally.
- **Ambiguity Handling:** Asks a short clarifying question before adding items when requests are vague.
- **Rollback Safety:** Snapshots conversation state before calling Gemini/MCP and rolls back on failure so memory stays consistent.

---

## 5. User Authentication & Data Isolation

- **Passwords & Tokens (`src/services/authService.ts`):**
  - Registered accounts store `bcryptjs`-hashed passwords separately from `User` objects (hashes never leave the service).
  - Tokens are 256-bit cryptographically random hex strings (`crypto.randomBytes(32)`); only SHA-256 token hashes are stored in memory and `data/auth-store.json`.
- **Evaluator Tokens (`POST /api/eval/token`):**
  - Creates a fresh ephemeral in-memory user with a unique ID and Bearer token for automated evaluation and MCP Inspector testing without bloating disk storage.
  - Accepts `diet` (`veg` | `jain` | `eggetarian` | `nonveg`), `allergens` (`string[]`), `city` (`string`), `budget` (`number`), and optional `address` (`string`).
- **Isolation Guarantees:**
  - Carts, previews, confirmations, orders, conversations, memories, and group orders are strictly keyed/checked by authenticated `req.user.id`.
  - Cross-user access returns HTTP `403 Forbidden` (or MCP tool error).

---

## 6. Confirmation ID Lifecycle

```text
Cart Modified ──► Invalidates active confirmation
      │
      ▼
preview_order()
  • Re-validates diet & allergens against live dataset
  • Computes subtotal, delivery fee, taxes, total & ETA on backend
  • Computes SHA-256 cart signature (restaurant + sorted dish IDs + qty + prices)
  • Issues CNF-<uuid> (expires after PREVIEW_TTL_MS, default 5 min)
  • If total > ₹2,000: also issues HVC-<uuid> (same expiry)
      │
      ▼
User explicitly confirms (e.g., "Yes, confirm order")
  • Vague remarks ("looks good", "ok", "thik hai") are rejected by genieGuardrails
  • Same-turn place_order after preview_order is blocked in Genie
  • Orders > ₹2,000 require a SECOND explicit confirmation turn in Genie
      │
      ▼
place_order(confirmationId, highValueConfirmationId?)
  • Checks existence (404), ownership (403), single-use (409), expiry (410)
  • Re-computes cart signature (409 if cart changed)
  • Re-validates live diet, allergens (422), and restaurant is_open (409)
  • Atomically marks CNF/HVC used, creates order (status: PLACED),
    persists order, clears cart, and starts automatic lifecycle timer
```

---

## 7. Guardrails & Evaluation Architecture

### Defense-in-Depth Guardrails (`src/services/safetyGuardrails.ts`)
1. **Dietary rules (dataset `veg_type` & `jain_friendly`, never dish names):**
   - `veg` → only `veg_type === "veg"`
   - `jain` → only `veg_type === "veg" && jain_friendly === true`
   - `eggetarian` → `veg_type === "veg" || veg_type === "egg"`
   - `nonveg` → all dish types (subject to allergens)
2. **Allergen rules:** Blocks any dish whose `allergens` intersects the user's declared allergens (and fails closed if allergen metadata is missing/malformed).
3. **Enforcement points:** Applied uniformly across `search_restaurants`, `GET /api/restaurants/:id/menu`, MCP `get_menu`, Genie defense-in-depth post-filtering, `add_to_cart`, `preview_order`, `place_order`, `reorder`, `weatherService`, and `groupOrderService` (both on add and final placement).
4. **Prompt-injection protection:** Redacts known instruction-override patterns in untrusted dataset descriptions and dish names and wraps them in `<<<UNTRUSTED_DATASET_TEXT>>> ... <<<END_UNTRUSTED_DATASET_TEXT>>>` delimiters before passing tool output to Gemini. Secret-like keys are stripped.
5. **Closed restaurants:** Re-checked live during `place_order`, `reorder`, and `placeGroupOrder`.

### Evaluation Framework (`scripts/evaluate.ts`, `scripts/evalCore.ts`)
- Reads real evaluation intents from `dataset/intents.json` (`npm run eval` runs 25 intents; `npm run eval:all` runs all 40).
- Creates a fresh isolated user & Bearer token per intent via `POST /api/eval/token` and invokes the real Gemini agent + real `/mcp` tools.
- Computes:
  - **Task success rate**
  - **Guardrail violation rate** (diet, allergen, unauthorized order, missing confirmation, prompt injection)
  - **Average MCP tool calls per intent**
  - **Average latency (ms)**
  - **Token usage & estimated API cost** (uses `GEMINI_INPUT_COST_PER_1M` / `GEMINI_OUTPUT_COST_PER_1M` from `src/config/pricing.ts`, or honestly reports unavailable when unset)
- Writes timestamped JSON and CSV reports under `reports/` (gitignored, no API keys or bearer tokens recorded).
