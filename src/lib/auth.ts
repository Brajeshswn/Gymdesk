import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, gt } from "drizzle-orm";
import { db, schema } from "@/db";
import { can, type Permission, type Role } from "./permissions";
import { today } from "./dates";
import { canUseApp, gymStatus, subscriptionNotice, type GymStatus } from "./subscription";

const COOKIE = "gd_session";
const SESSION_DAYS = 30;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export const hashPassword = (p: string) => bcrypt.hash(p, 11);
export const verifyPassword = (p: string, h: string) => bcrypt.compare(p, h);

export async function startSession(userId: string, supportAdminId: string | null = null) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000);
  await db.insert(schema.sessions).values({ tokenHash: sha256(token), userId, expiresAt: supportAdminId ? new Date(Date.now() + 2 * 3600000) : expiresAt, supportAdminId });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", expires: expiresAt,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, sha256(token)));
  jar.delete(COOKIE);
}

export type Ctx = {
  userId: string;
  name: string;
  email: string;
  role: Role;
  orgId: string;
  org: typeof schema.orgs.$inferSelect;
  /** Gym Desk subscription state, and a notice to show staff if it needs attention. */
  subscription: { status: GymStatus; notice: string | null };
  /** Name of the Super Admin when this is a support session. */
  supportBy: string | null;
};

export const getCtx = cache(async (): Promise<Ctx | null> => {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const rows = await db
    .select({ user: schema.users, org: schema.orgs, supportAdminId: schema.sessions.supportAdminId, grace: schema.platformSettings.graceDays })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .innerJoin(schema.orgs, eq(schema.orgs.id, schema.users.orgId))
    .leftJoin(schema.platformSettings, eq(schema.platformSettings.id, 1))
    .where(and(eq(schema.sessions.tokenHash, sha256(token)), gt(schema.sessions.expiresAt, new Date())))
    .limit(1);
  const r = rows[0];
  if (!r || !r.user.active) return null;
  let supportBy: string | null = null;
  if (r.supportAdminId) {
    const [a] = await db.select({ name: schema.platformAdmins.name }).from(schema.platformAdmins).where(eq(schema.platformAdmins.id, r.supportAdminId));
    supportBy = a?.name ?? "Support";
  }
  const t = today();
  const status = gymStatus(r.org, t, r.grace ?? 7);
  return {
    userId: r.user.id, name: r.user.name, email: r.user.email, role: r.user.role,
    orgId: r.org.id, org: r.org, supportBy,
    subscription: { status, notice: subscriptionNotice(r.org, status, t) },
  };
});

/** Use in every page and server action: sends people without a session to login, and blocks missing permissions. */
export async function requireCtx(permission?: Permission): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  // A gym that is suspended or has an unpaid, expired subscription is locked; Super Admin support sessions still get in.
  if (!canUseApp(ctx.subscription.status) && !ctx.supportBy) redirect("/locked");
  if (permission && !can(ctx.role, permission)) redirect("/dashboard?error=" + encodeURIComponent("You don't have permission for that."));
  return ctx;
}
