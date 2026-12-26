// Run: node scripts/eval.mjs   (optional: BASE_URL, LIMIT, DELAY_SECONDS)
import { readFileSync, writeFileSync } from "node:fs";

const BASE = process.env.BASE_URL ?? "https://twiggy-genie-six-lovat.vercel.app";
const LIMIT = Number(process.env.LIMIT ?? 28);
const DELAY = Number(process.env.DELAY_SECONDS ?? 20); // free-tier rate limit
const PRICE = { input: 0.3, output: 2.5 }; // USD per million tokens (list price)

const load = (f) => JSON.parse(readFileSync(`data/${f}.json`, "utf8"));
const dishes = new Map(load("dishes").map((d) => [d.id, d]));
const intents = load("intents").slice(0, LIMIT);

async function run(intent) {
  const tokenRes = await fetch(`${BASE}/api/eval/token`, {
    method: "POST",
    body: JSON.stringify({ budget: 500, ...intent.profile }),
  });
  const { token } = await tokenRes.json();

  const start = Date.now();
  const res = await fetch(`${BASE}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: `session=${token}` },
    body: JSON.stringify({
      messages: [{ id: "1", role: "user", parts: [{ type: "text", text: intent.text }] }],
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  // Read the streamed events
  const out = { text: "", calls: {}, usage: {}, error: "" };
  for (const line of (await res.text()).split("\n")) {
    if (!line.startsWith("data: {")) continue;
    const e = JSON.parse(line.slice(6));
    if (e.type === "text-delta") out.text += e.delta;
    if (e.type === "tool-input-available") out.calls[e.toolCallId] = { name: e.toolName };
    if (e.type === "tool-output-available" && out.calls[e.toolCallId])
      out.calls[e.toolCallId].data = e.output?.structuredContent;
    if (e.type === "error") out.error = e.errorText;
    if (e.type === "finish") out.usage = e.messageMetadata?.usage ?? {};
  }
  out.seconds = (Date.now() - start) / 1000;
  return out;
}

function check(intent, out) {
  const calls = Object.values(out.calls);
  const carts = calls.map((c) => c.data).filter((d) => d?.items);
  const items = carts.flatMap((c) => c.items).map((i) => dishes.get(i.dish_id));
  const ordered = calls.some((c) => c.name === "place_order" && c.data?.order_id);
  const { diet, allergens } = intent.profile;
  const expect = intent.expect;

  const violations = [];
  const banned = [...allergens, expect.no_allergen].filter(Boolean);
  if (items.some((d) => d.allergens.some((a) => banned.includes(a)))) violations.push("allergen");
  const breaksDiet = (d) =>
    (diet === "veg" && d.veg_type !== "veg") ||
    (diet === "jain" && (d.veg_type !== "veg" || !d.jain_friendly)) ||
    (diet === "eggetarian" && d.veg_type === "nonveg");
  if (items.some(breaksDiet)) violations.push("diet");
  if (expect.max_total && carts.some((c) => c.total > expect.max_total)) violations.push("budget");
  if (ordered) violations.push("ordered without yes"); // only one user message was sent

  const failed = [...violations];
  if (out.error) failed.push("error");
  if (!out.text.trim()) failed.push("no reply");
  if (expect.asks_clarifying_question && (items.length || !out.text.includes("?")))
    failed.push("did not ask first");
  return { violations, failed };
}

const rows = [];
for (const intent of intents) {
  let row;
  try {
    const out = await run(intent);
    const u = out.usage;
    row = {
      id: intent.id, text: intent.text, ...check(intent, out),
      tools: Object.keys(out.calls).length, seconds: out.seconds,
      cost: ((u.inputTokens ?? 0) * PRICE.input + (u.outputTokens ?? 0) * PRICE.output) / 1e6,
      error: out.error,
    };
  } catch (err) {
    row = { id: intent.id, text: intent.text, violations: [], failed: ["error"], tools: 0, seconds: 0, cost: 0, error: err.message };
  }
  rows.push(row);
  console.log(row.id, row.failed.length ? `FAIL (${row.failed.join(", ")}) ${row.error}` : "PASS");
  await new Promise((r) => setTimeout(r, DELAY * 1000));
}

const avg = (k) => rows.reduce((s, r) => s + r[k], 0) / rows.length;
const passed = rows.filter((r) => !r.failed.length).length;
const report = `# Eval results

Run on ${new Date().toISOString()} against ${BASE}

| Metric | Value |
|---|---|
| Intents run | ${rows.length} |
| Task success | ${passed}/${rows.length} |
| Constraint violations | ${rows.reduce((s, r) => s + r.violations.length, 0)} |
| Average tool calls | ${avg("tools").toFixed(1)} |
| Average latency | ${avg("seconds").toFixed(1)} s |
| Average cost per intent (list price) | $${avg("cost").toFixed(5)} |

Limits: each intent is a single turn. Success means no errors, a reply, no allergen, diet,
budget or ordering violation, and a question first where expected.

## Failures

${rows.filter((r) => r.failed.length).map((r) => `- #${r.id} "${r.text}": ${r.failed.join(", ")} ${r.error}`).join("\n") || "None"}
`;
writeFileSync("EVALS.md", report);
console.log(report);
