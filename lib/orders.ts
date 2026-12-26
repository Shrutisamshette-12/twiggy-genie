import { randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { blockedReason } from "./commerce";

type Row = Record<string, any>;
const db = () => neon(process.env.DATABASE_URL!);

export async function viewCart(user: Row) {
  const items = await db()`
    SELECT d.id AS dish_id, d.name, d.price, c.qty, d.restaurant_id
    FROM cart_items c JOIN dishes d ON d.id = c.dish_id
    WHERE c.user_id = ${user.id} ORDER BY d.id`;
  const total = items.reduce((sum, i) => sum + i.price * i.qty, 0);
  return { items, total };
}

// quantity is added to the cart; a negative number reduces or removes
export async function addToCart(user: Row, dishId: string, quantity = 1) {
  if (!Number.isInteger(quantity) || Math.abs(quantity) > 50) {
    return { error: "Quantity must be a whole number up to 50" };
  }
  const [dish] = await db()`
    SELECT d.*, r.is_open, r.city FROM dishes d
    JOIN restaurants r ON r.id = d.restaurant_id WHERE d.id = ${dishId}`;
  if (!dish) return { error: "Dish not found" };

  const cart = await viewCart(user);
  const current = cart.items.find((i) => i.dish_id === dishId)?.qty ?? 0;
  const qty = current + quantity;

  if (qty <= 0) {
    await db()`DELETE FROM cart_items
      WHERE user_id = ${user.id} AND dish_id = ${dishId}`;
    return viewCart(user);
  }

  // Guardrails
  const reason = blockedReason(user, dish);
  if (reason) return { error: reason };
  if (!dish.is_open) return { error: "Restaurant is closed" };
  if (dish.city !== user.city) return { error: "Does not deliver to your city" };
  if (cart.items.some((i) => i.restaurant_id !== dish.restaurant_id)) {
    return { error: "Cart has another restaurant. Remove those items first" };
  }

  await db()`
    INSERT INTO cart_items (user_id, dish_id, qty)
    VALUES (${user.id}, ${dishId}, ${qty})
    ON CONFLICT (user_id, dish_id) DO UPDATE SET qty = ${qty}`;
  return viewCart(user);
}

export async function previewOrder(user: Row) {
  const cart = await viewCart(user);
  if (cart.items.length === 0) return { error: "Cart is empty" };

  const id = randomUUID();
  await db()`
    INSERT INTO confirmations (id, user_id, cart, total, expires_at)
    VALUES (${id}, ${user.id}, ${JSON.stringify(cart.items)}::jsonb,
            ${cart.total}, now() + interval '10 minutes')`;

  return {
    confirmation_id: id,
    ...cart,
    over_budget: cart.total > user.budget,
    needs_extra_confirmation: cart.total > 2000,
  };
}

export async function placeOrder(
  user: Row,
  confirmationId: string,
  confirmLarge = false
) {
  const cart = await viewCart(user);
  if (cart.items.length === 0) return { error: "Cart is empty" };
  if (cart.total > 2000 && !confirmLarge) {
    return { error: "Total is above ₹2000. Ask the user to confirm again" };
  }
  const restaurantId = cart.items[0].restaurant_id;
  const [r] = await db()`
    SELECT is_open FROM restaurants WHERE id = ${restaurantId}`;
  if (!r.is_open) return { error: "Restaurant is closed" };

  const items = JSON.stringify(cart.items);

  // One statement: use the confirmation, create the order, empty the cart
  const [order] = await db()`
    WITH used AS (
      UPDATE confirmations SET used_at = now()
      WHERE id = ${confirmationId} AND user_id = ${user.id}
        AND used_at IS NULL AND expires_at > now()
        AND cart = ${items}::jsonb
      RETURNING id, total
    ), created AS (
      INSERT INTO orders (user_id, restaurant_id, items, total, confirmation_id)
      SELECT ${user.id}, ${restaurantId}, ${items}::jsonb, total, id FROM used
      RETURNING id, total
    ), emptied AS (
      DELETE FROM cart_items
      WHERE user_id = ${user.id} AND EXISTS (SELECT 1 FROM used)
    )
    SELECT * FROM created`;

  if (!order) {
    return { error: "Invalid, expired or outdated confirmation. Preview again" };
  }
  return { order_id: order.id, total: order.total, status: "PLACED" };
}

// Simulator: status depends on the seconds since the order was placed
function statusOf(order: Row) {
  if (order.cancelled_at) return "CANCELLED";
  const s = (Date.now() - new Date(order.placed_at).getTime()) / 1000;
  if (s < 30) return "PLACED";
  if (s < 90) return "ACCEPTED";
  if (s < 240) return "PREPARING";
  if (s < 420) return "OUT_FOR_DELIVERY";
  return "DELIVERED";
}

export async function trackOrder(user: Row, orderId: number) {
  const [order] = await db()`
    SELECT * FROM orders WHERE id = ${orderId} AND user_id = ${user.id}`;
  if (!order) return { error: "Order not found" };
  return {
    order_id: order.id,
    total: order.total,
    items: order.items,
    status: statusOf(order),
  };
}

export async function cancelOrder(user: Row, orderId: number) {
  const order = await trackOrder(user, orderId);
  if (!order.status) return order;
  if (["OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"].includes(order.status)) {
    return { error: `Cannot cancel: order is ${order.status}` };
  }
  await db()`UPDATE orders SET cancelled_at = now()
    WHERE id = ${orderId} AND user_id = ${user.id}`;
  return { order_id: orderId, status: "CANCELLED" };
}