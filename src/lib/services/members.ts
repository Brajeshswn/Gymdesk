import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { today } from "@/lib/dates";
import { membershipStatus, type MemberStatus } from "@/lib/status";
import { audit, sellPlan, UserError, type PayMode, type SCtx } from "./core";

export type MemberListRow = {
  id: string; code: string; name: string; phone: string; branchId: string; branch: string;
  planName: string | null; startDate: string | null; endDate: string | null; msStatus: string | null;
  due: number; status: MemberStatus; trainerId: string | null;
};

/** Members with their current plan, dues and status. Scoped to the gym, and to the branch when one is picked. */
export async function listMembers(ctx: SCtx, opts: { q?: string; branchId?: string | null } = {}): Promise<MemberListRow[]> {
  const q = (opts.q || "").trim();
  const digits = q.replace(/\D/g, "");
  const branch = opts.branchId === undefined ? ctx.branchId : opts.branchId;
  const rows = await db.execute<{
    id: string; code: string; name: string; phone: string; branch_id: string; branch: string; trainer_id: string | null;
    plan_name: string | null; start_date: string | null; end_date: string | null; ms_status: string | null; due: string;
  }>(sql`
    select m.id, m.code, m.name, m.phone, m.branch_id, b.name as branch, m.trainer_id,
      p.name as plan_name, cm.start_date::text, cm.end_date::text, cm.status as ms_status,
      coalesce(inv.total,0) - coalesce(pay.paid,0) as due
    from members m
    join branches b on b.id = m.branch_id
    left join lateral (select * from memberships x where x.member_id = m.id and x.status <> 'cancelled' order by x.end_date desc limit 1) cm on true
    left join plans p on p.id = cm.plan_id
    left join lateral (select sum(total_paise) as total from invoices i where i.member_id = m.id) inv on true
    left join lateral (select sum(amount_paise) as paid from payments y where y.member_id = m.id) pay on true
    where m.org_id = ${ctx.orgId}
      ${branch ? sql`and m.branch_id = ${branch}` : sql``}
      ${q ? sql`and (m.name ilike ${"%" + q + "%"} or m.code ilike ${q + "%"} ${digits.length >= 4 ? sql`or regexp_replace(m.phone,'\\D','','g') like ${"%" + digits + "%"}` : sql``})` : sql``}
    order by cm.end_date nulls last, m.name`);
  const t = today();
  return rows.map((r) => ({
    id: r.id, code: r.code, name: r.name, phone: r.phone, branchId: r.branch_id, branch: r.branch, trainerId: r.trainer_id,
    planName: r.plan_name, startDate: r.start_date, endDate: r.end_date, msStatus: r.ms_status, due: Number(r.due),
    status: membershipStatus(r.end_date && r.ms_status ? { endDate: r.end_date, status: r.ms_status } : null, t, ctx.org.reminderDays),
  }));
}

export async function nextMemberCode(ctx: SCtx): Promise<string> {
  const r = await db.execute<{ n: number | null }>(sql`
    select max(nullif(regexp_replace(code, '\\D', '', 'g'), '')::int) as n from members where org_id = ${ctx.orgId}`);
  return "M" + ((r[0].n ?? 1000) + 1);
}

export type NewMember = {
  name: string; phone: string; email?: string | null; gender?: string | null; dob?: string | null; goal?: string | null;
  branchId: string; trainerId?: string | null; stateCode?: string | null; notes?: string | null;
  planId?: string | null; startDate?: string; discountPaise?: number; paidPaise?: number; mode?: PayMode; reference?: string | null;
  leadId?: string | null;
};

export async function createMember(ctx: SCtx, input: NewMember) {
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(schema.branches).where(and(eq(schema.branches.id, input.branchId), eq(schema.branches.orgId, ctx.orgId)));
    if (!b) throw new UserError("Pick a branch.");
    const dupe = await tx.select({ id: schema.members.id, code: schema.members.code }).from(schema.members)
      .where(and(eq(schema.members.orgId, ctx.orgId), eq(schema.members.phone, input.phone))).limit(1);
    if (dupe.length) throw new UserError(`A member with this mobile number already exists (${dupe[0].code}).`);
    // Serialise code allocation per gym so two desks adding members at once get different codes.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"member-code:" + ctx.orgId}))`);
    const r = await tx.execute<{ n: number | null }>(sql`
      select max(nullif(regexp_replace(code, '\\D', '', 'g'), '')::int) as n from members where org_id = ${ctx.orgId}`);
    const code = "M" + ((r[0].n ?? 1000) + 1);
    const [m] = await tx.insert(schema.members).values({
      orgId: ctx.orgId, branchId: b.id, code, name: input.name, phone: input.phone, email: input.email || null,
      gender: input.gender || null, dob: input.dob || null, goal: input.goal || null, trainerId: input.trainerId || null,
      stateCode: input.stateCode || null, notes: input.notes || null, joinedOn: today(),
    }).returning();
    let invoiceId: string | null = null;
    if (input.planId) {
      const sold = await sellPlan(tx, ctx, {
        memberId: m.id, planId: input.planId, startDate: input.startDate, discountPaise: input.discountPaise,
        paidPaise: input.paidPaise ?? 0, mode: input.mode ?? "upi", reference: input.reference,
      });
      invoiceId = sold.invoice.id;
    }
    if (input.leadId) {
      await tx.update(schema.leads).set({ stage: "won", convertedMemberId: m.id })
        .where(and(eq(schema.leads.id, input.leadId), eq(schema.leads.orgId, ctx.orgId)));
    }
    await audit(tx, ctx, "member.created", "member", m.id, { code });
    return { member: m, invoiceId };
  });
}

export async function updateMember(ctx: SCtx, id: string, input: Partial<NewMember>) {
  const [m] = await db.update(schema.members).set({
    name: input.name, phone: input.phone, email: input.email || null, gender: input.gender || null, dob: input.dob || null,
    goal: input.goal || null, trainerId: input.trainerId || null, stateCode: input.stateCode || null, notes: input.notes || null,
    ...(input.branchId ? { branchId: input.branchId } : {}),
  }).where(and(eq(schema.members.id, id), eq(schema.members.orgId, ctx.orgId))).returning();
  if (!m) throw new UserError("Member not found.");
  await audit(db, ctx, "member.updated", "member", id);
  return m;
}

export async function renew(ctx: SCtx, memberId: string, input: { planId: string; startDate?: string; discountPaise?: number; paidPaise: number; mode: PayMode; reference?: string | null }) {
  return db.transaction((tx) => sellPlan(tx, ctx, { memberId, ...input }));
}

export async function memberProfile(ctx: SCtx, id: string) {
  const [m] = await db.select().from(schema.members).where(and(eq(schema.members.id, id), eq(schema.members.orgId, ctx.orgId)));
  if (!m) return null;
  const [memberships, invoices, payments, visits, branch, trainer] = await Promise.all([
    db.execute<{ id: string; plan: string; start_date: string; end_date: string; status: string; price_paise: number; discount_paise: number; frozen_on: string | null }>(sql`
      select ms.id, p.name as plan, ms.start_date::text, ms.end_date::text, ms.status, ms.price_paise, ms.discount_paise, ms.frozen_on::text
      from memberships ms join plans p on p.id = ms.plan_id where ms.member_id = ${id} and ms.org_id = ${ctx.orgId} order by ms.end_date desc`),
    db.execute<{ id: string; number: string; issued_on: string; total_paise: number; paid: string; description: string }>(sql`
      select i.id, i.number, i.issued_on::text, i.total_paise, i.description, coalesce(sum(p.amount_paise),0) as paid
      from invoices i left join payments p on p.invoice_id = i.id where i.member_id = ${id} and i.org_id = ${ctx.orgId}
      group by i.id order by i.issued_on desc, i.number desc`),
    db.execute<{ id: string; amount_paise: number; mode: PayMode; paid_on: string; number: string }>(sql`
      select y.id, y.amount_paise, y.mode, y.paid_on::text, i.number from payments y join invoices i on i.id = y.invoice_id
      where y.member_id = ${id} and y.org_id = ${ctx.orgId} order by y.paid_on desc, y.created_at desc`),
    db.execute<{ day: string }>(sql`select day::text from checkins where member_id = ${id} and org_id = ${ctx.orgId} and day >= current_date - 60 order by day desc`),
    db.select().from(schema.branches).where(eq(schema.branches.id, m.branchId)),
    m.trainerId ? db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, m.trainerId)) : Promise.resolve([]),
  ]);
  const due = invoices.reduce((s, i) => s + i.total_paise - Number(i.paid), 0);
  const cur = memberships.find((x) => x.status !== "cancelled") ?? null;
  return {
    member: m, branch: branch[0], trainer: trainer[0]?.name ?? null,
    memberships, invoices: invoices.map((i) => ({ ...i, paid: Number(i.paid) })), payments, visits: visits.map((v) => v.day),
    current: cur, due,
    status: membershipStatus(cur ? { endDate: cur.end_date, status: cur.status } : null, today(), ctx.org.reminderDays),
  };
}

export function fillTemplate(tpl: string, v: { name: string; plan: string; gym: string; date: string }) {
  return tpl.replaceAll("{name}", v.name).replaceAll("{plan}", v.plan).replaceAll("{gym}", v.gym).replaceAll("{date}", v.date);
}

/** wa.me link; Indian 10-digit numbers get the 91 country code. */
export function whatsappLink(phone: string, text: string) {
  let d = phone.replace(/\D/g, "");
  if (d.length === 10) d = "91" + d;
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}
