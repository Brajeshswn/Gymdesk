import { and, eq, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/db";
import { addDays, daysBetween, financialYear, fmtDate, today } from "@/lib/dates";
import { gstSplit } from "@/lib/money";
import type { Role } from "@/lib/permissions";

export type Org = typeof schema.orgs.$inferSelect;
/** What every service needs to know about the caller. Services only ever touch rows of ctx.orgId. */
export type SCtx = { orgId: string; userId: string | null; role: Role; org: Org };

export class UserError extends Error {}

export const PAY_MODES = ["upi", "cash", "card", "bank_transfer"] as const;
export type PayMode = (typeof PAY_MODES)[number];
export const PAY_MODE_LABEL: Record<PayMode, string> = { upi: "UPI", cash: "Cash", card: "Card", bank_transfer: "Bank transfer" };

export async function audit(tx: Tx | typeof db, ctx: SCtx, action: string, entity: string, entityId: string | null, data?: unknown) {
  await tx.insert(schema.auditLog).values({ orgId: ctx.orgId, userId: ctx.userId, action, entity, entityId, data: data ?? null });
}

/** Next invoice number, gapless per gym per financial year: INV/26-27/00001. Locks the counter row. */
export async function nextInvoiceNumber(tx: Tx, orgId: string, onDate: string): Promise<string> {
  const fy = financialYear(onDate);
  const rows = await tx.execute<{ last: number }>(sql`
    insert into invoice_counters (org_id, fy, last) values (${orgId}, ${fy}, 1)
    on conflict (org_id, fy) do update set last = invoice_counters.last + 1
    returning last`);
  return `INV/${fy}/${String(rows[0].last).padStart(5, "0")}`;
}

export async function getMemberRow(tx: Tx | typeof db, ctx: SCtx, memberId: string) {
  const [m] = await tx.select().from(schema.members)
    .where(and(eq(schema.members.id, memberId), eq(schema.members.orgId, ctx.orgId))).limit(1);
  if (!m) throw new UserError("Member not found.");
  return m;
}

export async function getPlanRow(tx: Tx | typeof db, ctx: SCtx, planId: string) {
  const [p] = await tx.select().from(schema.plans)
    .where(and(eq(schema.plans.id, planId), eq(schema.plans.orgId, ctx.orgId))).limit(1);
  if (!p) throw new UserError("Plan not found.");
  return p;
}

/** Latest non-cancelled membership of a member. */
export async function currentMembership(tx: Tx | typeof db, ctx: SCtx, memberId: string) {
  const rows = await tx.select().from(schema.memberships)
    .where(and(eq(schema.memberships.memberId, memberId), eq(schema.memberships.orgId, ctx.orgId), sql`${schema.memberships.status} <> 'cancelled'`))
    .orderBy(sql`${schema.memberships.endDate} desc`).limit(1);
  return rows[0] ?? null;
}

export async function memberDue(tx: Tx | typeof db, ctx: SCtx, memberId: string): Promise<number> {
  const r = await tx.execute<{ due: string }>(sql`
    select coalesce((select sum(total_paise) from invoices where member_id=${memberId} and org_id=${ctx.orgId}),0)
         - coalesce((select sum(amount_paise) from payments where member_id=${memberId} and org_id=${ctx.orgId}),0) as due`);
  return Number(r[0].due);
}

type SellInput = {
  memberId: string; planId: string; startDate?: string; discountPaise?: number;
  paidPaise: number; mode: PayMode; reference?: string | null;
};

/**
 * Sell a plan to a member: creates the membership, a GST invoice for the net price,
 * and a payment for what was paid now. Anything unpaid stays as dues on the invoice.
 */
export async function sellPlan(tx: Tx, ctx: SCtx, input: SellInput) {
  const member = await getMemberRow(tx, ctx, input.memberId);
  const plan = await getPlanRow(tx, ctx, input.planId);
  const t = today();
  const discount = Math.max(0, Math.min(input.discountPaise ?? 0, plan.pricePaise));
  if (discount > 0 && !(ctx.role === "owner" || ctx.role === "manager")) throw new UserError("Only owners and managers can give discounts.");
  const net = plan.pricePaise - discount;
  const paid = Math.max(0, Math.min(input.paidPaise, net));

  let start = input.startDate || t;
  if (!input.startDate) {
    const cur = await currentMembership(tx, ctx, member.id);
    if (cur && cur.status === "active" && cur.endDate >= t) start = addDays(cur.endDate, 1);
  }
  const end = addDays(start, plan.durationDays - 1);

  const [ms] = await tx.insert(schema.memberships).values({
    orgId: ctx.orgId, memberId: member.id, planId: plan.id, startDate: start, endDate: end,
    pricePaise: plan.pricePaise, discountPaise: discount, createdBy: ctx.userId,
  }).returning();

  const interState = !!(member.stateCode && ctx.org.stateCode && member.stateCode !== ctx.org.stateCode);
  const g = gstSplit(net, ctx.org.gstRate, { inclusive: ctx.org.pricesIncludeGst, interState });
  const number = await nextInvoiceNumber(tx, ctx.orgId, t);
  const [inv] = await tx.insert(schema.invoices).values({
    orgId: ctx.orgId, memberId: member.id, membershipId: ms.id, number, issuedOn: t,
    description: `${plan.name} membership, ${fmtDate(start)} to ${fmtDate(end)}`,
    taxablePaise: g.taxable, cgstPaise: g.cgst, sgstPaise: g.sgst, igstPaise: g.igst, totalPaise: g.total, createdBy: ctx.userId,
  }).returning();

  if (paid > 0) {
    await tx.insert(schema.payments).values({
      orgId: ctx.orgId, invoiceId: inv.id, memberId: member.id,
      amountPaise: paid, mode: input.mode, reference: input.reference || null, paidOn: t, receivedBy: ctx.userId,
    });
  }
  // Renewed: any WhatsApp reminder still waiting for this member is no longer needed.
  await tx.execute(sql`update messages set status = 'skipped' where org_id = ${ctx.orgId} and member_id = ${member.id} and status = 'queued'`);
  await audit(tx, ctx, "plan.sold", "membership", ms.id, { plan: plan.name, net, discount, paid, invoice: number });
  return { membership: ms, invoice: inv };
}

/** Collect money against a member's oldest unpaid invoices first. */
export async function collectDue(ctx: SCtx, memberId: string, amountPaise: number, mode: PayMode, reference?: string | null) {
  if (amountPaise <= 0) throw new UserError("Enter an amount above zero.");
  return db.transaction(async (tx) => {
    await getMemberRow(tx, ctx, memberId);
    const open = await tx.execute<{ id: string; open: string }>(sql`
      select i.id, i.total_paise - coalesce(sum(p.amount_paise),0) as open
      from invoices i left join payments p on p.invoice_id = i.id
      where i.member_id = ${memberId} and i.org_id = ${ctx.orgId}
      group by i.id having i.total_paise - coalesce(sum(p.amount_paise),0) > 0
      order by i.issued_on, i.number`);
    const totalOpen = open.reduce((s, r) => s + Number(r.open), 0);
    if (amountPaise > totalOpen) throw new UserError("That is more than the member owes.");
    let left = amountPaise;
    for (const r of open) {
      if (left <= 0) break;
      const take = Math.min(left, Number(r.open));
      await tx.insert(schema.payments).values({
        orgId: ctx.orgId, invoiceId: r.id, memberId,
        amountPaise: take, mode, reference: reference || null, paidOn: today(), receivedBy: ctx.userId,
      });
      left -= take;
    }
    await audit(tx, ctx, "due.collected", "member", memberId, { amountPaise, mode });
  });
}

export async function freeze(ctx: SCtx, memberId: string) {
  return db.transaction(async (tx) => {
    const cur = await currentMembership(tx, ctx, memberId);
    if (!cur || cur.status !== "active" || cur.endDate < today()) throw new UserError("Only a running membership can be frozen.");
    await tx.update(schema.memberships).set({ status: "frozen", frozenOn: today() }).where(eq(schema.memberships.id, cur.id));
    await audit(tx, ctx, "membership.frozen", "membership", cur.id);
  });
}

/** Unfreezing pushes the end date out by the number of days the membership was frozen. */
export async function unfreeze(ctx: SCtx, memberId: string) {
  return db.transaction(async (tx) => {
    const cur = await currentMembership(tx, ctx, memberId);
    if (!cur || cur.status !== "frozen" || !cur.frozenOn) throw new UserError("This membership is not frozen.");
    const days = Math.max(0, daysBetween(cur.frozenOn, today()));
    const end = addDays(cur.endDate, days);
    await tx.update(schema.memberships).set({ status: "active", frozenOn: null, endDate: end }).where(eq(schema.memberships.id, cur.id));
    await audit(tx, ctx, "membership.unfrozen", "membership", cur.id, { days, end });
  });
}
