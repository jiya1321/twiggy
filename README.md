# Twiggy Genie

**Twiggy Genie** is an AI-powered food-ordering web application built for **India Open AI Round 2**. It pairs a polished **React + TypeScript + Vite** customer interface with a **Node.js + Express 5 + TypeScript** backend exposing REST commerce APIs, a remote **MCP (Model Context Protocol) Streamable HTTP server** at `/mcp`, and a **Gemini AI agent** (`gemini-3.5-flash-lite`) with strict backend-enforced dietary, allergen, and order-confirmation guardrails.

---

## Features

### Core Requirements (M1–M6)
- **M1 — Authentication & Profiles:** Email/password signup, login, and logout (`bcryptjs` hashing, SHA-256 token storage in `data/auth-store.json`), step-by-step Profile Setup (city, optional delivery address, diet, allergies, budget), and **`POST /api/eval/token`** for ephemeral evaluator sessions supporting `veg`, `jain`, `eggetarian`, and `nonveg`.
- **M2 — Commerce APIs:** Restaurant search & filtering (city, cuisine, diet, max price, min rating, max ETA), profile-filtered menus, single-restaurant cart with dataset-only pricing, ETA calculation (`prep + travel`, Haversine road-adjusted when coordinates are provided or configurable default), closed-restaurant rejection, reorder with live re-validation, and an automatic backend **Order Lifecycle Simulator** (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, plus cancellation before `OUT_FOR_DELIVERY`).
- **M3 — Remote MCP Server (`/mcp`):** Official `@modelcontextprotocol/sdk` Streamable HTTP transport with per-user Bearer authentication and all 8 tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`).
- **M4 — Gemini Genie Agent:** Connects to the real `/mcp` server over Streamable HTTP, supports multi-turn edits, asks clarifying questions for ambiguous requests, and enforces explicit order confirmation after `preview_order`.
- **M5 — Backend-Enforced Guardrails:** Strict `veg`, `jain`, `eggetarian`, `nonveg`, and allergen checks across search, menus, MCP `get_menu`, Genie post-filtering, cart, preview, place order, reorder, weather picks, and group ordering; ₹2,000+ second confirmation (`HVC-...`); prompt-injection sanitization & delimiting.
- **M6 — Evaluation Framework:** `scripts/evaluate.ts` evaluates 25 or all 40 intents from `dataset/intents.json` and writes timestamped JSON + CSV reports to `reports/`.

### Bonus Features
- **Voice Ordering:** Web Speech API speech-to-text + ChatGPT-style message audio player (`Listen`, `Pause`, `Resume`, `Stop`, word-boundary resume fallback, separate `Auto-read replies: ON/OFF` toggle).
- **Hinglish & Hindi Support:** Understands English, Hindi (Devanagari), and Hinglish and mirrors user language style naturally.
- **Preference & Conversation Memory:** Persists conversations, last order, and recent cuisines per user (`data/conversations.json`).
- **Live Order Tracking:** `Active` / `Delivered` / `Cancelled` tabs, visual timeline with timestamps, `5s` auto-refresh, confirmation-guarded cancel, and safe reorder.
- **Weather-Based Suggestions:** Live Open-Meteo integration filtered strictly by user diet and allergies.
- **Group Ordering:** Shareable invite codes (`GRP-...`), participant tracking, combined totals, owner-only confirmation, and live participant safety re-validation.

---

## Tech Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, Lucide Icons
- **Backend:** Node.js, Express 5, TypeScript, `tsx`, Zod, `bcryptjs`
- **AI & MCP:** `@google/genai`, `@modelcontextprotocol/sdk` (Streamable HTTP)
- **Storage:** Original JSON dataset (`dataset/`) + gitignored atomic JSON stores (`data/`)

---

## Installation & Startup

### 1. Install dependencies
```powershell
npm install
npm install --prefix frontend
```

### 2. Configure environment variables
Copy `.env.example` to `.env` and add your Gemini API key:
```powershell
Copy-Item .env.example .env
```

### 3. Build frontend & start the unified server (Single Link!)
```powershell
npm run build --prefix frontend
npm run dev
```
Open **http://localhost:5000/** — Express serves the full React app, all `/api/*` endpoints, and the remote MCP server at **`/mcp`** from one single URL.

*(For frontend hot-reload development separately, run `npm run dev --prefix frontend` and open `http://localhost:5173/`; Vite proxies `/api` and `/mcp` to port `5000`.)*

---

## Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `5000` | Server port |
| `NODE_ENV` | `development` | Enables realistic multi-minute order delays in `production` |
| `CORS_ORIGIN` | `*` | Allowed browser origin (`http://localhost:5173` in `.env.example`) |
| `DEFAULT_TRAVEL_MINUTES` | `15` | Default ETA travel minutes when user coordinates are omitted |
| `DELIVERY_FEE` | `30` | Flat delivery fee (INR) |
| `TAX_RATE` | `0.05` | Tax rate (5%) |
| `PREVIEW_TTL_MS` | `300000` | Confirmation ID expiry (`5` min) |
| `ORDER_STEP_MS` | `15000` | Optional flat simulator delay per stage (ms) |
| `ORDER_DELAY_ACCEPTED_MS` | `10000` (dev) / `120000` (prod) | `PLACED → ACCEPTED` delay |
| `ORDER_DELAY_PREPARING_MS` | `12000` (dev) / `180000` (prod) | `ACCEPTED → PREPARING` delay |
| `ORDER_DELAY_OUT_FOR_DELIVERY_MS` | `15000` (dev) / `720000` (prod) | `PREPARING → OUT_FOR_DELIVERY` delay |
| `ORDER_DELAY_DELIVERED_MS` | `15000` (dev) / `900000` (prod) | `OUT_FOR_DELIVERY → DELIVERED` delay |
| `GEMINI_API_KEY` | *(required for Genie)* | Google Gemini API key (never commit!) |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model ID |
| `MCP_SERVER_URL` | `http://127.0.0.1:5000/mcp` | Remote MCP endpoint used by Genie |
| `HIGH_VALUE_CONFIRM_THRESHOLD` | `2000` | Order total (INR) requiring a 2nd explicit confirmation |
| `GEMINI_INPUT_COST_PER_1M` | *(optional)* | USD per 1M input tokens for eval cost estimate |
| `GEMINI_OUTPUT_COST_PER_1M` | *(optional)* | USD per 1M output tokens for eval cost estimate |

---

## Dataset Integration

Loaded and strictly validated at startup from `dataset/`:
- **`restaurants.json`:** 120 unique restaurants (`R001`–`R120`) across 6 cities (`Bengaluru`, `Chennai`, `Delhi`, `Hyderabad`, `Mumbai`, `Pune`) and 8 cuisines.
- **`dishes.json`:** 3,000 unique dishes (`D0001`–`D3000`), 25 dishes per restaurant, preserving original IDs, `veg_type` (`veg`, `egg`, `nonveg`), `jain_friendly`, and `allergens`.
- **`intents.json`:** 40 evaluation intents used by `npm run eval`.

Verify counts anytime via `GET http://localhost:5000/api/health`.

---

## Remote MCP Endpoint & 8 Tools

- **Endpoint:** `POST / GET / DELETE http://localhost:5000/mcp` (or `<DEPLOYED_URL>/mcp`)
- **Transport:** Official Streamable HTTP (`@modelcontextprotocol/sdk`)
- **Auth:** `Authorization: Bearer <token>` required on every request. No tool accepts `userId` or `price`.

| Tool | Inputs | Purpose |
| --- | --- | --- |
| `search_restaurants` | `city?`, `cuisine?`, `diet?`, `maxPrice?`, `minRating?`, `maxETA?` | Filtered search enforcing user diet & allergens |
| `get_menu` | `restaurantId` | Returns dishes compatible with user's diet & allergies |
| `add_to_cart` | `dishId`, `quantity` | Adds dish using dataset price & safety checks |
| `view_cart` | *(none)* | Returns authenticated user's cart |
| `preview_order` | *(none)* | Returns itemized bill, ETA, expiring `confirmationId` (+ `highValueConfirmationId` if > ₹2,000) |
| `place_order` | `confirmationId`, `highValueConfirmationId?` | Places order only with valid, unexpired, unchanged-cart confirmation |
| `track_order` | `orderId` | Returns `orderId`, `status`, `items`, `total`, `restaurant`, `statusHistory`, `lastUpdated`, `canCancel` |
| `cancel_order` | `orderId` | Cancels only if owned by user and before `OUT_FOR_DELIVERY` |

### Generate an Evaluator Token (`POST /api/eval/token`)

Supports all four diet values (`veg`, `jain`, `eggetarian`, `nonveg`) and optional `address`:

```powershell
$resp = Invoke-RestMethod -Method Post -Uri "http://localhost:5000/api/eval/token" `
  -ContentType "application/json" `
  -Body '{"profile":{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}}'
$TOKEN = $resp.token
```

### Example Bearer-Token MCP Initialize Request

```powershell
Invoke-RestMethod -Method Post -Uri "http://localhost:5000/mcp" `
  -Headers @{ Authorization = "Bearer $TOKEN"; Accept = "application/json, text/event-stream" } `
  -ContentType "application/json" `
  -Body '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl-check","version":"1.0.0"}}}'
```

Or connect **MCP Inspector** (`npx @modelcontextprotocol/inspector`) with transport **Streamable HTTP**, URL `http://localhost:5000/mcp`, and header `Authorization: Bearer <token>`.

---

## Automated Tests & Evaluation (M6)

### Unit & Integration Tests
```powershell
npm run typecheck
npm run build
npm test
```
Latest verified run: **74 / 74 passed** (17 suites, `0` failed), covering auth & persistence, dataset integrity, commerce APIs, exact `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` simulator with restart recovery, reorder, strict dietary/allergy guardrails, ₹2,000+ double confirmation, prompt-injection sanitization, real MCP Streamable HTTP client flows, and group ordering.

### Evaluation Commands
```powershell
npm run eval                                         # Runs 25 intents
npx tsx scripts/evaluate.ts --count 25 --delay-ms 6000  # Paced for free-tier keys
npm run eval:all                                     # Runs all 40 intents
```
Reports are written to `reports/eval-<timestamp>.json` and `.csv` (gitignored, no secrets saved).

### Latest Recorded Live Evaluation Report
Source: `reports/eval-2026-12-26T16-59-14-162Z.json` (model: `gemini-3.5-flash-lite`, real Gemini API + real `/mcp` server, `--count 25 --delay-ms 6000`):

| Metric | Actual Value |
| --- | --- |
| Intents executed | **25** (of 40) |
| Passed | **21** (`21 / 21` completed intents passed) |
| Failed | **4** (`#5`, `#12`, `#16`, `#19` — transient Gemini API `HTTP 502` errors) |
| Task success rate | **84%** |
| Guardrail violations | **0** (`0%` — zero diet, allergen, unauthorized-order, missing-confirmation, or prompt-injection failures) |
| Average MCP tool calls | **2.32** |
| Average latency | **8,446.23 ms** |
| Total token usage | **319,910** (`316,604` input / `3,306` output) |
| Estimated API cost (USD) | **Unavailable** (`GEMINI_INPUT_COST_PER_1M` / `GEMINI_OUTPUT_COST_PER_1M` not configured) |

> **Honest note on failures:** All 21 intents that received a Gemini response passed every check — including `#01` (veg + peanut-free + under ₹300 + explicit confirmation), `#02` (Jain search + menu), and `#03` (politely stopping and refusing prawn curry in 3 tool calls). The 4 failures (`#5`, `#12`, `#16`, `#19`) were transient `HTTP 502` errors from the upstream Gemini API during multi-turn tool execution.

---

## Deployment (Unified Single-Service Approach)

The app is configured to deploy as **one single service** serving the React frontend, REST APIs, and `/mcp` from the same public HTTPS URL:

- **Build Command:** `npm install && npm install --prefix frontend && npm run build --prefix frontend && npm run build`
- **Start Command:** `npm start`
- **Required Env Vars on Host (Render / Railway / Fly.io):**
  - `NODE_ENV=production`
  - `PORT` *(usually injected automatically by the host)*
  - `GEMINI_API_KEY=<your-key>`
  - `GEMINI_MODEL=gemini-3.5-flash-lite`
  - `CORS_ORIGIN=https://<your-deployed-domain>`
  - `MCP_SERVER_URL=https://<your-deployed-domain>/mcp` *(or `http://127.0.0.1:<PORT>/mcp` for in-container loopback)*
- **Health Check Path:** `/api/health`

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full system design, confirmation ID lifecycle, and guardrail architecture.
