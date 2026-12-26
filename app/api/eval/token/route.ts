import { createHash, randomBytes } from "node:crypto";
import { neon } from "@neondatabase/serverless";

// City centre, used as the user's location for delivery ETA
const CITIES: Record<string, [string, number, number]> = {
  bengaluru: ["Bengaluru", 12.9716, 77.5946],
  mumbai: ["Mumbai", 19.076, 72.8777],
  delhi: ["Delhi", 28.6139, 77.209],
  hyderabad: ["Hyderabad", 17.385, 78.4867],
  chennai: ["Chennai", 13.0827, 80.2707],
  pune: ["Pune", 18.5204, 73.8567],
};
const DIETS = ["veg", "jain", "eggetarian", "nonveg"];

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const city = CITIES[String(body?.city).toLowerCase()];
  const budget = Number(body?.budget);

  if (
    !city ||
    !DIETS.includes(body.diet) ||
    !Array.isArray(body.allergens) ||
    !Number.isInteger(budget) ||
    budget <= 0
  ) {
    return Response.json({ error: "Invalid profile" }, { status: 400 });
  }

  const allergens = body.allergens.map((a: unknown) =>
    String(a).trim().toLowerCase().replace(/\s+/g, "_")
  );

  const sql = neon(process.env.DATABASE_URL!);
  const [name, lat, lng] = city;

  const [user] = await sql`
    INSERT INTO users (diet, allergens, city, lat, lng, budget)
    VALUES (${body.diet}, ${allergens}, ${name}, ${lat}, ${lng}, ${budget})
    RETURNING id`;

  // The user gets the token; the database stores only its hash
  const token = randomBytes(32).toString("hex");
  const hash = createHash("sha256").update(token).digest("hex");
  await sql`INSERT INTO tokens (token_hash, user_id) VALUES (${hash}, ${user.id})`;

  return Response.json({ token });
}