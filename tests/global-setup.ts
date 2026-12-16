import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL || "postgres://postgres@localhost:5432/gymdesk_test";
  process.env.DATABASE_URL = url;
  const c = postgres(url, { max: 1, onnotice: () => {} });
  await c.unsafe("drop schema if exists public cascade; create schema public; drop schema if exists drizzle cascade;");
  await migrate(drizzle(c), { migrationsFolder: "./drizzle" });
  await c.end();
}
