import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { getUser } from "../../../lib/commerce";

const CITIES: Record<string, [number, number]> = {
  Bengaluru: [12.9716, 77.5946], Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209], Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707], Pune: [18.5204, 73.8567],
};
const DIETS = ["veg", "jain", "eggetarian", "nonveg"];
const db = () => neon(process.env.DATABASE_URL!);
const fail = (error: string, status = 400) => Response.json({ error }, { status });

// Passwords are stored as "salt:hash", never as plain text
const hashPassword = (password: string, salt: string) =>
  scryptSync(password, salt, 64).toString("hex");

// Create a session token and put it in a cookie that scripts can't read
async function startSession(userId: number) {
  const token = randomBytes(32).toString("hex");
  const hash = createHash("sha256").update(token).digest("hex");
  await db()`INSERT INTO tokens (token_hash, user_id) VALUES (${hash}, ${userId})`;
  return Response.json({ ok: true }, {
    headers: {
      "Set-Cookie": `session=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=604800`,
    },
  });
}

export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  const email = String(b?.email ?? "").trim().toLowerCase();
  const password = String(b?.password ?? "");
  if (!email.includes("@") || password.length < 8) {
    return fail("Enter a valid email and a password of 8 or more characters");
  }

  if (b.mode === "login") {
    const [user] = await db()`
      SELECT id, password_hash FROM users WHERE email = ${email}`;
    const [salt, saved] = String(user?.password_hash ?? "").split(":");
    const ok = saved && timingSafeEqual(
      Buffer.from(saved, "hex"),
      Buffer.from(hashPassword(password, salt), "hex")
    );
    return ok ? startSession(user.id) : fail("Wrong email or password", 401);
  }

  const place = CITIES[b.city];
  const budget = Number(b.budget);
  const address = String(b.address ?? "").trim();
  if (!place || !DIETS.includes(b.diet) || !address || !Number.isInteger(budget) || budget <= 0) {
    return fail("Fill in address, city, diet and budget");
  }
  const allergens = String(b.allergens ?? "")
    .split(",")
    .map((a) => a.trim().toLowerCase().replace(/\s+/g, "_"))
    .filter(Boolean);

  const salt = randomBytes(16).toString("hex");
  const stored = `${salt}:${hashPassword(password, salt)}`;
  const [user] = await db()`
    INSERT INTO users (email, password_hash, address, city, lat, lng, diet, allergens, budget)
    VALUES (${email}, ${stored}, ${address}, ${b.city}, ${place[0]}, ${place[1]},
            ${b.diet}, ${allergens}, ${budget})
    ON CONFLICT (email) DO NOTHING
    RETURNING id`;
  return user ? startSession(user.id) : fail("This email is already registered", 409);
}