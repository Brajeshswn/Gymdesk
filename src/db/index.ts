import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

// Reuse one pool across hot reloads in development.
const g = globalThis as unknown as { __pg?: ReturnType<typeof postgres> };
// prepare:false keeps it compatible with Supabase's transaction pooler (port 6543).
const client = g.__pg ?? postgres(url, { max: 10, prepare: false });
if (process.env.NODE_ENV !== "production") g.__pg = client;

export const db = drizzle(client, { schema });
export type DB = typeof db;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export { schema };
