// Normalises a Postgres URL for postgres.js. Hosted providers (Neon, Supabase) add
// query options such as channel_binding that postgres.js would otherwise send to the
// server as session settings, which the server rejects.
export function dbUrl(preferUnpooled = false): string {
  const raw = (preferUnpooled && process.env.DATABASE_URL_UNPOOLED) || process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!raw) throw new Error("DATABASE_URL is not set");
  const u = new URL(raw);
  u.searchParams.delete("channel_binding");
  return u.toString();
}
