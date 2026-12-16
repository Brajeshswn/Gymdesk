import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { db, schema } from "@/db";
import type { AdminCtx } from "./services/platform";

// Super Admin sessions are separate from gym staff sessions: different cookie, different table.
const COOKIE = "gd_admin";
const HOURS = 12;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export async function startAdminSession(adminId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + HOURS * 3600000);
  await db.insert(schema.adminSessions).values({ tokenHash: sha256(token), adminId, expiresAt });
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/", expires: expiresAt });
}

export async function endAdminSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.delete(schema.adminSessions).where(eq(schema.adminSessions.tokenHash, sha256(token)));
  jar.delete(COOKIE);
}

export const getAdmin = cache(async (): Promise<AdminCtx | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [r] = await db.select({ a: schema.platformAdmins }).from(schema.adminSessions)
    .innerJoin(schema.platformAdmins, eq(schema.platformAdmins.id, schema.adminSessions.adminId))
    .where(and(eq(schema.adminSessions.tokenHash, sha256(token)), gt(schema.adminSessions.expiresAt, new Date()))).limit(1);
  if (!r || !r.a.active) return null;
  return { adminId: r.a.id, name: r.a.name, email: r.a.email };
});

export async function requireAdmin(): Promise<AdminCtx> {
  const a = await getAdmin();
  if (!a) redirect("/admin/login");
  return a;
}
