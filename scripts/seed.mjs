import { readFileSync } from "node:fs";
import { config } from "dotenv";
import { neon } from "@neondatabase/serverless";

config({ path: ".env.local" }); // loads DATABASE_URL
const sql = neon(process.env.DATABASE_URL);

const tables = [
  `CREATE TABLE IF NOT EXISTS restaurants (
    id text PRIMARY KEY, name text, city text, cuisine text, description text,
    lat float, lng float, rating float, open_hours text, is_open boolean, price_band int)`,
  `CREATE TABLE IF NOT EXISTS dishes (
    id text PRIMARY KEY, restaurant_id text REFERENCES restaurants(id), name text,
    veg_type text, jain_friendly boolean, spice_level int, allergens text[],
    price int, prep_minutes int, rating float)`,
  `CREATE TABLE IF NOT EXISTS users (
    id serial PRIMARY KEY, email text UNIQUE, password_hash text, address text,
    city text, lat float, lng float,
    diet text NOT NULL CHECK (diet IN ('veg','jain','eggetarian','nonveg')),
    allergens text[] NOT NULL DEFAULT '{}', budget int)`,
  `CREATE TABLE IF NOT EXISTS tokens (
    token_hash text PRIMARY KEY, user_id int NOT NULL REFERENCES users(id),
    created_at timestamptz DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS cart_items (
    user_id int REFERENCES users(id), dish_id text REFERENCES dishes(id),
    qty int NOT NULL CHECK (qty > 0), PRIMARY KEY (user_id, dish_id))`,
  `CREATE TABLE IF NOT EXISTS confirmations (
    id text PRIMARY KEY, user_id int NOT NULL REFERENCES users(id),
    cart jsonb NOT NULL, total int NOT NULL,
    expires_at timestamptz NOT NULL, used_at timestamptz)`,
  `CREATE TABLE IF NOT EXISTS orders (
    id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id),
    restaurant_id text REFERENCES restaurants(id), items jsonb NOT NULL,
    total int NOT NULL, confirmation_id text UNIQUE REFERENCES confirmations(id),
    placed_at timestamptz DEFAULT now(), cancelled_at timestamptz)`,
];

for (const statement of tables) await sql.query(statement);

// Restaurants first, because dishes point to them
for (const name of ["restaurants", "dishes"]) {
  const rows = readFileSync(`data/${name}.json`, "utf8");
  await sql.query(
    `INSERT INTO ${name} SELECT * FROM json_populate_recordset(NULL::${name}, $1::json)
     ON CONFLICT (id) DO NOTHING`,
    [rows]
  );
  const [{ count }] = await sql.query(`SELECT count(*) FROM ${name}`);
  console.log(name, count);
}
