import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { dbUrl } from "./url";

const url = dbUrl();

// Reuse one pool across hot reloads in development.
const g = globalThis as unknown as { __pg?: ReturnType<typeof postgres> };
// prepare:false keeps it compatible with transaction poolers (Neon's -pooler host, Supabase port 6543).
// Pages run several queries at once (the dashboard runs 8), so the pool allows that many in parallel;
// the pooler multiplexes them, so this costs the database nothing. Idle connections are closed after
// 30 s, so a function that wakes up later opens a fresh one instead of waiting on a dead socket.
const client = g.__pg ?? postgres(url, { max: 10, prepare: false, idle_timeout: 30, connect_timeout: 10 });
if (process.env.NODE_ENV !== "production") g.__pg = client;

export const db = drizzle(client, { schema });
export type DB = typeof db;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export { schema };
