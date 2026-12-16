import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { daysBetween, today } from "@/lib/dates";
import { membershipStatus, type MemberStatus } from "@/lib/status";
import { currentMembership, memberDue, type SCtx } from "./core";

export type CheckinResult =
  | { kind: "not_found"; query: string }
  | { kind: "denied"; memberId: string; name: string; code: string; reason: string; status: MemberStatus }
  | { kind: "ok"; memberId: string; name: string; code: string; plan: string; endDate: string; daysLeft: number; due: number; already: string | null; status: MemberStatus };

export async function findMember(ctx: SCtx, query: string) {
  const q = query.trim();
  if (!q) return null;
  const digits = q.replace(/\D/g, "");
  const byCode = await db.select().from(schema.members)
    .where(and(eq(schema.members.orgId, ctx.orgId), sql`lower(${schema.members.code}) = ${q.toLowerCase()}`)).limit(1);
  if (byCode.length) return byCode[0];
  if (digits.length >= 6) {
    const byPhone = await db.select().from(schema.members)
      .where(and(eq(schema.members.orgId, ctx.orgId), sql`regexp_replace(${schema.members.phone}, '\\D', '', 'g') like ${"%" + digits}`)).limit(2);
    if (byPhone.length === 1) return byPhone[0];
  }
  return null;
}

/** Front-desk check-in: lets members with a running plan in, records one visit per day, flags dues and renewals. */
export async function checkIn(ctx: SCtx, query: string, method = "desk"): Promise<CheckinResult> {
  const m = await findMember(ctx, query);
  if (!m) return { kind: "not_found", query };
  const t = today();
  const cur = await currentMembership(db, ctx, m.id);
  const status = membershipStatus(cur, t, ctx.org.reminderDays);
  if (!cur || status === "expired" || status === "frozen" || cur.startDate > t) {
    const reason = !cur ? "No membership on record." : status === "frozen" ? "Membership is frozen." : cur.startDate > t ? `Membership starts on ${cur.startDate}.` : `Membership ended on ${cur.endDate}.`;
    return { kind: "denied", memberId: m.id, name: m.name, code: m.code, reason, status };
  }
  const branchId = ctx.branchId ?? m.branchId;
  const inserted = await db.insert(schema.checkins).values({ orgId: ctx.orgId, branchId, memberId: m.id, day: t, method, byUser: ctx.userId })
    .onConflictDoNothing().returning();
  let already: string | null = null;
  if (!inserted.length) {
    const [prev] = await db.select().from(schema.checkins).where(and(eq(schema.checkins.memberId, m.id), eq(schema.checkins.day, t)));
    already = prev ? prev.at.toISOString() : null;
  }
  const [plan] = await db.select({ name: schema.plans.name }).from(schema.plans).where(eq(schema.plans.id, cur.planId));
  return {
    kind: "ok", memberId: m.id, name: m.name, code: m.code, plan: plan?.name ?? "", endDate: cur.endDate,
    daysLeft: daysBetween(t, cur.endDate), due: await memberDue(db, ctx, m.id), already, status,
  };
}

export async function todaysCheckins(ctx: SCtx) {
  return db.execute<{ id: string; at: string; member_id: string; name: string; code: string; branch: string }>(sql`
    select c.id, c.at, c.member_id, m.name, m.code, b.name as branch from checkins c
    join members m on m.id = c.member_id join branches b on b.id = c.branch_id
    where c.org_id = ${ctx.orgId} and c.day = ${today()} ${ctx.branchId ? sql`and c.branch_id = ${ctx.branchId}` : sql``}
    order by c.at desc limit 200`);
}
