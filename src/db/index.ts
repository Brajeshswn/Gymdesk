import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { dbUrl } from "./url";

const url = dbUrl();

// Reuse one pool across hot reloads in development.
const g = globalThis as unknown as { __pg?: ReturnType<typeof postgres> };
// prepare:false keeps it compatible with Supabase's transaction pooler (port 6543).
const client = g.__pg ?? postgres(url, { max: process.env.VERCEL ? 3 : 10, prepare: false });
if (process.env.NODE_ENV !== "production") g.__pg = client;

export const db = drizzle(client, { schema });
export type DB = typeof db;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export { schema };
