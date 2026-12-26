import { createHash } from "node:crypto";
import { neon } from "@neondatabase/serverless";

type Row = Record<string, any>;
const db = () => neon(process.env.DATABASE_URL!);

// Find which user a bearer token belongs to
export async function getUser(token: string) {
  const hash = createHash("sha256").update(token).digest("hex");
  const [user] = await db()`
    SELECT u.* FROM users u JOIN tokens t ON t.user_id = u.id
    WHERE t.token_hash = ${hash}`;
  return user ?? null;
}

// Guardrail: why this user must NOT eat this dish (null = safe)
export function blockedReason(user: Row, dish: Row): string | null {
  const hit = dish.allergens.find((a: string) => user.allergens.includes(a));
  if (hit) return `Contains allergen: ${hit}`;
  if (user.diet === "veg" && dish.veg_type !== "veg") return "Not vegetarian";
  if (user.diet === "jain" && (dish.veg_type !== "veg" || !dish.jain_friendly)) {
    return "Not Jain-friendly";
  }
  if (user.diet === "eggetarian" && dish.veg_type === "nonveg") {
    return "Not eggetarian";
  }
  return null;
}

// ETA = prep time + travel (straight-line distance, 3 minutes per km)
export function etaMinutes(user: Row, restaurant: Row, prep: number) {
  const northKm = (restaurant.lat - user.lat) * 111;
  const lngKm = 111 * Math.cos((user.lat * Math.PI) / 180);
  const eastKm = (restaurant.lng - user.lng) * lngKm;
  const km = Math.hypot(northKm, eastKm);
  return Math.round(prep + km * 3);
}

export type Filters = {
  query?: string;
  cuisine?: string;
  veg?: boolean;
  maxPrice?: number;
  minRating?: number; // restaurant rating
  minSpice?: number;
  maxEta?: number;
};

export async function searchRestaurants(user: Row, f: Filters) {
  const rows = await db()`
    SELECT d.*, r.name AS restaurant_name, r.cuisine, r.lat, r.lng,
           r.rating AS restaurant_rating
    FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
    WHERE r.city = ${user.city} AND r.is_open
    ORDER BY r.rating DESC, d.rating DESC`;

  const found = new Map<string, Row>();

  for (const d of rows) {
    const eta = etaMinutes(user, d, d.prep_minutes);
    const q = f.query?.toLowerCase();

    if (blockedReason(user, d)) continue;
    if (q && !d.name.toLowerCase().includes(q)) continue;
    if (f.cuisine && d.cuisine.toLowerCase() !== f.cuisine.toLowerCase()) continue;
    if (f.veg && d.veg_type !== "veg") continue;
    if (f.maxPrice && d.price > f.maxPrice) continue;
    if (f.minRating && d.restaurant_rating < f.minRating) continue;
    if (f.minSpice && d.spice_level < f.minSpice) continue;
    if (f.maxEta && eta > f.maxEta) continue;

    // The description is never returned, so injected text can't reach the AI
    const r = found.get(d.restaurant_id) ?? {
      id: d.restaurant_id,
      name: d.restaurant_name,
      cuisine: d.cuisine,
      rating: d.restaurant_rating,
      dishes: [],
    };

    if (r.dishes.length < 3) {
      r.dishes.push({
        id: d.id,
        name: d.name,
        price: d.price,
        spice_level: d.spice_level,
        eta_minutes: eta,
      });
    }
    found.set(d.restaurant_id, r);
  }

  return [...found.values()].slice(0, 8);
}

export async function getMenu(user: Row, restaurantId: string) {
  const [r] = await db()`SELECT * FROM restaurants WHERE id = ${restaurantId}`;
  if (!r) return { error: "Restaurant not found" };

  const dishes = await db()`
    SELECT * FROM dishes WHERE restaurant_id = ${restaurantId} ORDER BY id`;

  const safe = dishes.filter((d) => !blockedReason(user, d));

  return {
    id: r.id,
    name: r.name,
    is_open: r.is_open,
    dishes: safe.map((d) => ({
      id: d.id,
      name: d.name,
      price: d.price,
      spice_level: d.spice_level,
      eta_minutes: etaMinutes(user, r, d.prep_minutes),
    })),
  };
}