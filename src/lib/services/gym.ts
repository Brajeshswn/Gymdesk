import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { UserError, audit, type SCtx } from "./core";

export const DEFAULT_PLANS = [
  { name: "Monthly", kind: "gym" as const, durationDays: 30, pricePaise: 150000 },
  { name: "Quarterly", kind: "gym" as const, durationDays: 90, pricePaise: 400000 },
  { name: "Half-yearly", kind: "gym" as const, durationDays: 180, pricePaise: 700000 },
  { name: "Annual", kind: "gym" as const, durationDays: 365, pricePaise: 1200000 },
  { name: "Personal training, 12 sessions", kind: "pt" as const, durationDays: 45, pricePaise: 600000, sessions: 12 },
];

/** Sign-up: a new gym with its first branch, its owner and starter plans. */
export async function createGym(input: { gymName: string; branchName?: string; ownerName: string; email: string; passwordHash: string; phone?: string }) {
  const email = input.email.trim().toLowerCase();
  return db.transaction(async (tx) => {
    const exists = await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1);
    if (exists.length) throw new UserError("An account with this email already exists. Log in instead.");
    const [org] = await tx.insert(schema.orgs).values({ name: input.gymName }).returning();
    const [branch] = await tx.insert(schema.branches).values({ orgId: org.id, name: input.branchName || "Main branch" }).returning();
    const [owner] = await tx.insert(schema.users).values({
      orgId: org.id, name: input.ownerName, email, phone: input.phone || null, passwordHash: input.passwordHash, role: "owner",
    }).returning();
    await tx.insert(schema.plans).values(DEFAULT_PLANS.map((p) => ({ ...p, orgId: org.id })));
    return { org, branch, owner };
  });
}

export async function updateGym(ctx: SCtx, input: Partial<typeof schema.orgs.$inferInsert>) {
  const gstin = input.gstin?.trim().toUpperCase() || null;
  if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) throw new UserError("That GSTIN doesn't look right. It has 15 characters, like 27ABCDE1234F1Z5.");
  await db.update(schema.orgs).set({ ...input, gstin, stateCode: gstin ? gstin.slice(0, 2) : null }).where(eq(schema.orgs.id, ctx.orgId));
  await audit(db, ctx, "gym.updated", "org", ctx.orgId);
}

export const listBranches = (ctx: SCtx) =>
  db.select().from(schema.branches).where(eq(schema.branches.orgId, ctx.orgId)).orderBy(schema.branches.createdAt);

export async function addBranch(ctx: SCtx, name: string, address?: string) {
  const [b] = await db.insert(schema.branches).values({ orgId: ctx.orgId, name, address: address || null }).returning();
  await audit(db, ctx, "branch.created", "branch", b.id);
  return b;
}

export const listPlans = (ctx: SCtx, activeOnly = false) =>
  db.select().from(schema.plans)
    .where(activeOnly ? and(eq(schema.plans.orgId, ctx.orgId), eq(schema.plans.active, true)) : eq(schema.plans.orgId, ctx.orgId))
    .orderBy(schema.plans.durationDays, schema.plans.pricePaise);

export async function savePlan(ctx: SCtx, p: { id?: string; name: string; kind: "gym" | "pt" | "class_pack"; durationDays: number; pricePaise: number; sessions?: number | null; active?: boolean }) {
  if (p.durationDays < 1) throw new UserError("Duration must be at least 1 day.");
  if (p.pricePaise < 0) throw new UserError("Price can't be negative.");
  if (p.id) {
    await db.update(schema.plans).set({ name: p.name, kind: p.kind, durationDays: p.durationDays, pricePaise: p.pricePaise, sessions: p.sessions ?? null, active: p.active ?? true })
      .where(and(eq(schema.plans.id, p.id), eq(schema.plans.orgId, ctx.orgId)));
  } else {
    await db.insert(schema.plans).values({ orgId: ctx.orgId, name: p.name, kind: p.kind, durationDays: p.durationDays, pricePaise: p.pricePaise, sessions: p.sessions ?? null });
  }
  await audit(db, ctx, "plan.saved", "plan", p.id ?? null, p);
}

export async function listStaff(ctx: SCtx) {
  return db.execute<{ id: string; name: string; email: string; phone: string | null; role: SCtx["role"]; branch: string | null; branch_id: string | null; speciality: string | null; active: boolean; pt_clients: string; weekly_classes: string }>(sql`
    select u.id, u.name, u.email, u.phone, u.role, b.name as branch, u.branch_id, u.speciality, u.active,
      (select count(*) from members m where m.trainer_id = u.id) as pt_clients,
      (select coalesce(sum(cardinality(c.weekdays)),0) from classes c where c.trainer_id = u.id and c.active) as weekly_classes
    from users u left join branches b on b.id = u.branch_id
    where u.org_id = ${ctx.orgId} order by u.active desc, u.role, u.name`);
}

export async function addStaff(ctx: SCtx, s: { name: string; email: string; phone?: string; role: SCtx["role"]; branchId?: string | null; speciality?: string; passwordHash: string }) {
  const email = s.email.trim().toLowerCase();
  const exists = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1);
  if (exists.length) throw new UserError("Someone already uses this email.");
  if (s.branchId) {
    const ok = await db.select().from(schema.branches).where(and(eq(schema.branches.id, s.branchId), eq(schema.branches.orgId, ctx.orgId)));
    if (!ok.length) throw new UserError("Pick a branch.");
  }
  const [u] = await db.insert(schema.users).values({
    orgId: ctx.orgId, name: s.name, email, phone: s.phone || null, role: s.role, branchId: s.branchId || null,
    speciality: s.speciality || null, passwordHash: s.passwordHash,
  }).returning();
  await audit(db, ctx, "staff.created", "user", u.id, { role: s.role });
  return u;
}

export async function setStaffActive(ctx: SCtx, userId: string, active: boolean) {
  if (userId === ctx.userId) throw new UserError("You can't deactivate yourself.");
  await db.update(schema.users).set({ active }).where(and(eq(schema.users.id, userId), eq(schema.users.orgId, ctx.orgId)));
  if (!active) await db.delete(schema.sessions).where(eq(schema.sessions.userId, userId));
  await audit(db, ctx, active ? "staff.activated" : "staff.deactivated", "user", userId);
}

export const listTrainers = (ctx: SCtx) =>
  db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users)
    .where(and(eq(schema.users.orgId, ctx.orgId), eq(schema.users.role, "trainer"), eq(schema.users.active, true)));
