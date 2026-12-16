import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { addDays, today } from "@/lib/dates";
import { audit, UserError, type SCtx } from "./core";

export const STAGES = ["new", "contacted", "trial", "won", "lost"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = { new: "New", contacted: "Contacted", trial: "Trial booked", won: "Joined", lost: "Lost" };
export const SOURCES = ["Walk-in", "Phone call", "Instagram", "Facebook", "Google", "Referral", "Listing site", "Website"];

export async function listLeads(ctx: SCtx) {
  return db.execute<{ id: string; name: string; phone: string; source: string; stage: Stage; follow_up_on: string | null; notes: string | null; plan: string | null; interest_plan_id: string | null; branch_id: string; created_at: string; converted_member_id: string | null }>(sql`
    select l.id, l.name, l.phone, l.source, l.stage, l.follow_up_on::text, l.notes, p.name as plan, l.interest_plan_id, l.branch_id, l.created_at, l.converted_member_id
    from leads l left join plans p on p.id = l.interest_plan_id
    where l.org_id = ${ctx.orgId} ${ctx.branchId ? sql`and l.branch_id = ${ctx.branchId}` : sql``}
      and (l.stage not in ('won','lost') or l.created_at > now() - interval '60 days')
    order by l.follow_up_on nulls last, l.created_at desc`);
}

export async function createLead(ctx: SCtx, l: { name: string; phone: string; source: string; branchId: string; interestPlanId?: string | null; followUpOn?: string | null; notes?: string | null }) {
  const [b] = await db.select().from(schema.branches).where(and(eq(schema.branches.id, l.branchId), eq(schema.branches.orgId, ctx.orgId)));
  if (!b) throw new UserError("Pick a branch.");
  const [row] = await db.insert(schema.leads).values({
    orgId: ctx.orgId, branchId: b.id, name: l.name, phone: l.phone, source: l.source,
    interestPlanId: l.interestPlanId || null, followUpOn: l.followUpOn || addDays(today(), 1), notes: l.notes || null,
  }).returning();
  await audit(db, ctx, "lead.created", "lead", row.id);
  return row;
}

export async function setLeadStage(ctx: SCtx, id: string, stage: Stage, followUpOn?: string | null) {
  await db.update(schema.leads).set({
    stage, ...(stage === "won" || stage === "lost" ? {} : { followUpOn: followUpOn || addDays(today(), 2) }),
  }).where(and(eq(schema.leads.id, id), eq(schema.leads.orgId, ctx.orgId)));
}

export async function getLead(ctx: SCtx, id: string) {
  const [l] = await db.select().from(schema.leads).where(and(eq(schema.leads.id, id), eq(schema.leads.orgId, ctx.orgId)));
  return l ?? null;
}
