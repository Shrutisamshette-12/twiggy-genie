import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { getMenu, getUser, searchRestaurants } from "../../lib/commerce";
import {
  addToCart, cancelOrder, placeOrder, previewOrder, trackOrder, viewCart,
} from "../../lib/orders";

// Output shapes
const dish = z.object({
  id: z.string(), name: z.string(), price: z.number(),
  spice_level: z.number(), eta_minutes: z.number(),
});
const item = z.object({
  dish_id: z.string(), name: z.string(), price: z.number(),
  qty: z.number(), restaurant_id: z.string(),
});
const cart = z.object({ items: z.array(item), total: z.number() });
const orderStatus = z.object({ order_id: z.number(), status: z.string() });

// Every tool replies the same way; { error } becomes a tool error
function reply(data: any) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
    ...(data.error ? { isError: true } : { structuredContent: data }),
  };
}

async function handler(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer /i, "");
  const user = token ? await getUser(token) : null;
  if (!user) {
    return Response.json({ error: "Invalid or missing token" }, { status: 401 });
  }

  const mcp = createMcpHandler((server) => {
    server.registerTool("search_restaurants", {
      description: "Find open restaurants and dishes that are safe for this user. max_price is per dish, in rupees.",
      inputSchema: z.object({
        query: z.string().optional().describe("Part of a dish name"),
        cuisine: z.string().optional(),
        veg: z.boolean().optional(),
        max_price: z.number().optional(),
        min_rating: z.number().optional(),
        min_spice: z.number().optional().describe("0 to 5; spicy is 4 or more"),
        max_eta: z.number().optional().describe("Delivery time in minutes"),
      }),
      outputSchema: z.object({
        restaurants: z.array(z.object({
          id: z.string(), name: z.string(), cuisine: z.string(),
          rating: z.number(), dishes: z.array(dish),
        })),
      }),
    }, async (a) => reply({
      restaurants: await searchRestaurants(user, {
        query: a.query, cuisine: a.cuisine, veg: a.veg, maxPrice: a.max_price,
        minRating: a.min_rating, minSpice: a.min_spice, maxEta: a.max_eta,
      }),
    }));

    server.registerTool("get_menu", {
      description: "Safe dishes of one restaurant",
      inputSchema: z.object({ restaurant_id: z.string() }),
      outputSchema: z.object({
        id: z.string(), name: z.string(), is_open: z.boolean(), dishes: z.array(dish),
      }),
    }, async (a) => reply(await getMenu(user, a.restaurant_id)));

    server.registerTool("add_to_cart", {
      description: "Add a dish to the cart. A negative quantity reduces or removes it.",
      inputSchema: z.object({ dish_id: z.string(), quantity: z.number().int().default(1) }),
      outputSchema: cart,
    }, async (a) => reply(await addToCart(user, a.dish_id, a.quantity)));

    server.registerTool("view_cart", {
      description: "Show the cart",
      inputSchema: z.object({}),
      outputSchema: cart,
    }, async () => reply(await viewCart(user)));

    server.registerTool("preview_order", {
      description: "Preview the cart and get a confirmation id. Show it to the user and wait for yes.",
      inputSchema: z.object({}),
      outputSchema: cart.extend({
        confirmation_id: z.string(),
        over_budget: z.boolean(),
        needs_extra_confirmation: z.boolean(),
      }),
    }, async () => reply(await previewOrder(user)));

    server.registerTool("place_order", {
      description: "Place the order, only after the user says yes to the preview",
      inputSchema: z.object({
        confirmation_id: z.string(),
        confirm_large: z.boolean().default(false)
          .describe("True only if the user confirmed a second time a total above 2000"),
      }),
      outputSchema: orderStatus.extend({ total: z.number() }),
    }, async (a) => reply(await placeOrder(user, a.confirmation_id, a.confirm_large)));

    server.registerTool("track_order", {
      description: "Status of an order",
      inputSchema: z.object({ order_id: z.number().int() }),
      outputSchema: orderStatus.extend({ total: z.number(), items: z.array(item) }),
    }, async (a) => reply(await trackOrder(user, a.order_id)));

    server.registerTool("cancel_order", {
      description: "Cancel an order that is not yet out for delivery",
      inputSchema: z.object({ order_id: z.number().int() }),
      outputSchema: orderStatus,
    }, async (a) => reply(await cancelOrder(user, a.order_id)));
  });

  return mcp(req);
}

export { handler as GET, handler as POST, handler as DELETE };