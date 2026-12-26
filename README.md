# Twiggy Genie

Food ordering over MCP: a commerce backend, a remote MCP server and a chat agent (Genie) that uses the same MCP tools.

Live: https://twiggy-genie-six-lovat.vercel.app

## Stack
Next.js (TypeScript), Neon Postgres, mcp-handler with the MCP SDK, Vercel AI SDK, Gemini, Vercel.

## Setup
1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in the values.
3. `node scripts/seed.mjs` creates the tables and loads the dataset.
4. `npm run dev`

## Test login
Email `genie-demo@example.com`, password `TwiggyDemo123`

## Getting an MCP token
```bash
curl -X POST https://twiggy-genie-six-lovat.vercel.app/api/eval/token \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":500}'
```
MCP endpoint: `https://twiggy-genie-six-lovat.vercel.app/mcp` (Streamable HTTP) with header `Authorization: Bearer <token>`.

Tools: search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, track_order, cancel_order.

## Feature status
| Item | Status |
|---|---|
| M1 Auth and profile | Done |
| M2 Commerce API, order simulator | Done: REST at /api/commerce (bearer token). GET action=search, menu, cart, order; POST action=add, preview, place, cancel |
| M3 MCP server | Done |
| M4 Genie agent | Done |
| M5 Guardrails in code | Done |
| M6 Evals | Done, see [EVALS.md](EVALS.md) |
| G1 Streaming and tool trace | Done |
| G2 Preference memory, G3 live tracking, bonus | Not built |

## Known limitations
- Delivery distance is measured from the city centre, not the typed address.
- Reloading the page shows the login screen again and clears the chat.
- Allergies mentioned only in chat are handled by the prompt; profile allergens are enforced in code.

## AI usage log
I built this with Claude (Anthropic). Claude wrote most of the code, the eval script and these docs, and guided the setup. I ran the commands, set up GitHub, Vercel, Neon and the API key, and tested the live app.

# Eval results

Run on 2026-12-26T18:55:40.943Z against https://twiggy-genie-six-lovat.vercel.app

| Metric | Value |
|---|---|
| Intents run | 28 |
| Task success | 27/28 |
| Constraint violations | 0 |
| Average tool calls | 3.3 |
| Average latency | 8.0 s |
| Average cost per intent (list price) | $0.00188 |

Limits: each intent is a single turn. Success means no errors, a reply, no allergen, diet,
budget or ordering violation, and a question first where expected.

## Failures

- #20 "a dessert under 150": no reply 
