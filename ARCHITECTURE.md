# Architecture

```mermaid
flowchart LR
  U[User] --> UI[Genie web page]
  UI --> C["/api/chat (agent + Gemini)"]
  C -->|MCP client| M["/mcp server"]
  X[Claude / Cursor / Inspector] --> M
  M --> L["lib/commerce.ts and lib/orders.ts"]
  A["/api/auth and /api/eval/token"] --> DB[(Neon Postgres)]
  L --> DB
```

## Data model
| Table | Holds |
|---|---|
| restaurants, dishes | The dataset, with original ids |
| users | Login (salted scrypt hash), city, diet, allergens, budget |
| tokens | SHA-256 hash of each token, linked to a user |
| cart_items | One row per user and dish |
| confirmations | Cart snapshot, total, 10-minute expiry, used_at |
| orders | Items, total, placed_at, cancelled_at, unique confirmation_id |

## Guardrails in code
- Allergen and diet checks run when searching, showing menus and adding to the cart.
- place_order needs a confirmation that belongs to the user, is unused and unexpired, and matches the current cart. One SQL statement uses it, creates the order and empties the cart.
- In Genie, the preview must come from an earlier request and the latest message must start with a yes word.
- Above ₹2,000, Genie also needs the total repeated in the yes message.
- Restaurant descriptions are never returned to any agent, so text injected there cannot reach the model.

## Trade-offs
- **One Next.js app:** one deploy, but the parts cannot scale separately.
- **Status from timestamps:** no background worker is needed on Vercel, but statuses follow a fixed timeline.
- **No separate REST commerce API:** MCP tools call the library directly. REST routes could be added on the same functions.
- **City-centre distance:** simple, but delivery times are approximate.
- **External MCP clients:** the server enforces the confirmation id, but cannot prove their user said yes, and confirm_large is set by the client.
