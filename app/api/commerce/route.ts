import { getMenu, getUser, searchRestaurants } from "../../../lib/commerce";
import {
  addToCart, cancelOrder, placeOrder, previewOrder, trackOrder, viewCart,
} from "../../../lib/orders";

// REST version of the commerce API. Same functions and guardrails as MCP.
async function auth(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer /i, "");
  return token ? getUser(token) : null;
}

const unauthorized = () =>
  Response.json({ error: "Invalid or missing token" }, { status: 401 });
const send = (data: any) =>
  Response.json(data, { status: data.error ? 400 : 200 });

export async function GET(req: Request) {
  const user = await auth(req);
  if (!user) return unauthorized();

  const p = new URL(req.url).searchParams;
  const text = (key: string) => p.get(key) ?? undefined;
  const num = (key: string) => (p.get(key) ? Number(p.get(key)) : undefined);

  switch (p.get("action")) {
    case "search":
      return send({
        restaurants: await searchRestaurants(user, {
          query: text("query"),
          cuisine: text("cuisine"),
          veg: p.get("veg") === "true",
          maxPrice: num("max_price"),
          minRating: num("min_rating"),
          minSpice: num("min_spice"),
          maxEta: num("max_eta"),
        }),
      });
    case "menu":
      return send(await getMenu(user, p.get("restaurant_id") ?? ""));
    case "cart":
      return send(await viewCart(user));
    case "order":
      return send(await trackOrder(user, num("order_id") || 0));
    default:
      return send({ error: "Unknown action" });
  }
}

export async function POST(req: Request) {
  const user = await auth(req);
  if (!user) return unauthorized();

  const b = await req.json().catch(() => ({}));

  switch (b.action) {
    case "add":
      return send(await addToCart(user, String(b.dish_id), b.quantity ?? 1));
    case "preview":
      return send(await previewOrder(user));
    case "place":
      return send(
        await placeOrder(user, String(b.confirmation_id), b.confirm_large === true)
      );
    case "cancel":
      return send(await cancelOrder(user, Number(b.order_id) || 0));
    default:
      return send({ error: "Unknown action" });
  }
}