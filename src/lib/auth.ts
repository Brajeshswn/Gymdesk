import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, gt } from "drizzle-orm";
import { db, schema } from "@/db";
import { can, type Permission, type Role } from "./permissions";

const COOKIE = "gd_session";
const BRANCH_COOKIE = "gd_branch";
const SESSION_DAYS = 30;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export const hashPassword = (p: string) => bcrypt.hash(p, 11);
export const verifyPassword = (p: string, h: string) => bcrypt.compare(p, h);

export async function startSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000);
  await db.insert(schema.sessions).values({ tokenHash: sha256(token), userId, expiresAt });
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
  homeBranchId: string | null;
  /** Branch the screens are filtered to, or null for all branches. */
  branchId: string | null;
  org: typeof schema.orgs.$inferSelect;
};

export const getCtx = cache(async (): Promise<Ctx | null> => {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const rows = await db
    .select({ user: schema.users, org: schema.orgs })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .innerJoin(schema.orgs, eq(schema.orgs.id, schema.users.orgId))
    .where(and(eq(schema.sessions.tokenHash, sha256(token)), gt(schema.sessions.expiresAt, new Date())))
    .limit(1);
  const r = rows[0];
  if (!r || !r.user.active) return null;
  // Owners and managers can look across branches; front desk and trainers stay on their own branch.
  const roaming = r.user.role === "owner" || r.user.role === "manager" || !r.user.branchId;
  const picked = jar.get(BRANCH_COOKIE)?.value;
  let branchId: string | null = roaming ? (picked && picked !== "all" ? picked : null) : r.user.branchId;
  if (branchId) {
    const ok = await db.select({ id: schema.branches.id }).from(schema.branches)
      .where(and(eq(schema.branches.id, branchId), eq(schema.branches.orgId, r.org.id))).limit(1);
    if (!ok.length) branchId = null;
  }
  return {
    userId: r.user.id, name: r.user.name, email: r.user.email, role: r.user.role,
    orgId: r.org.id, homeBranchId: r.user.branchId, branchId, org: r.org,
  };
});

/** Use in every page and server action: sends people without a session to login, and blocks missing permissions. */
export async function requireCtx(permission?: Permission): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  if (permission && !can(ctx.role, permission)) redirect("/dashboard?error=" + encodeURIComponent("You don't have permission for that."));
  return ctx;
}

export async function setBranchCookie(branchId: string) {
  (await cookies()).set(BRANCH_COOKIE, branchId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 365 * 86400 });
}
