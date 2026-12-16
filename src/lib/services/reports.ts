import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { addDays, monthStart, today, TZ } from "@/lib/dates";
import type { SCtx } from "./core";

const br = (ctx: SCtx, col = "branch_id") => (ctx.branchId ? sql`and ${sql.raw(col)} = ${ctx.branchId}` : sql``);

export async function revenueByMonth(ctx: SCtx, months = 6) {
  const t = today();
  const from = monthStart(addDays(monthStart(t), -31 * (months - 1) + 15));
  const rows = await db.execute<{ m: string; total: string }>(sql`
    select to_char(paid_on,'YYYY-MM') as m, sum(amount_paise) as total from payments
    where org_id = ${ctx.orgId} and paid_on >= ${from} ${br(ctx)} group by 1`);
  const map = new Map(rows.map((r) => [r.m, Number(r.total)]));
  const out: { key: string; label: string; total: number }[] = [];
  const [y, m] = t.split("-").map(Number);
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    const key = d.toISOString().slice(0, 7);
    out.push({ key, label: d.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" }), total: map.get(key) ?? 0 });
  }
  return out;
}

export async function paymentsList(ctx: SCtx, opts: { q?: string; mode?: string; from?: string; to?: string; limit?: number }) {
  const q = (opts.q || "").trim();
  return db.execute<{ id: string; amount_paise: number; mode: string; paid_on: string; reference: string | null; invoice_id: string; number: string; member: string; code: string; member_id: string }>(sql`
    select y.id, y.amount_paise, y.mode, y.paid_on::text, y.reference, i.id as invoice_id, i.number, m.name as member, m.code, m.id as member_id
    from payments y join invoices i on i.id = y.invoice_id join members m on m.id = y.member_id
    where y.org_id = ${ctx.orgId} ${br(ctx, "y.branch_id")}
      ${opts.mode ? sql`and y.mode = ${opts.mode}` : sql``}
      ${opts.from ? sql`and y.paid_on >= ${opts.from}` : sql``}
      ${opts.to ? sql`and y.paid_on <= ${opts.to}` : sql``}
      ${q ? sql`and (m.name ilike ${"%" + q + "%"} or i.number ilike ${"%" + q + "%"} or m.code ilike ${q + "%"})` : sql``}
    order by y.paid_on desc, y.created_at desc limit ${opts.limit ?? 100}`);
}

export async function duesList(ctx: SCtx) {
  return db.execute<{ member_id: string; name: string; code: string; phone: string; due: string }>(sql`
    select m.id as member_id, m.name, m.code, m.phone, sum(i.total_paise) - coalesce(sum(p.paid),0) as due
    from invoices i join members m on m.id = i.member_id
    left join lateral (select sum(amount_paise) as paid from payments where invoice_id = i.id) p on true
    where i.org_id = ${ctx.orgId} ${br(ctx, "m.branch_id")}
    group by m.id having sum(i.total_paise) - coalesce(sum(p.paid),0) > 0 order by due desc`);
}

export async function invoiceDetail(ctx: SCtx, id: string) {
  const [inv] = await db.select().from(schema.invoices).where(and(eq(schema.invoices.id, id), eq(schema.invoices.orgId, ctx.orgId)));
  if (!inv) return null;
  const [member] = await db.select().from(schema.members).where(eq(schema.members.id, inv.memberId));
  const [branch] = await db.select().from(schema.branches).where(eq(schema.branches.id, inv.branchId));
  const pays = await db.select().from(schema.payments).where(eq(schema.payments.invoiceId, id));
  return { inv, member, branch, pays, paid: pays.reduce((s, p) => s + p.amountPaise, 0) };
}

/** Invoice-wise GST register for a period, ready for the accountant (GSTR-1 B2C). */
export async function gstRegister(ctx: SCtx, from: string, to: string) {
  return db.execute<{ number: string; issued_on: string; member: string; sac: string; taxable_paise: number; cgst_paise: number; sgst_paise: number; igst_paise: number; total_paise: number }>(sql`
    select i.number, i.issued_on::text, m.name as member, i.sac, i.taxable_paise, i.cgst_paise, i.sgst_paise, i.igst_paise, i.total_paise
    from invoices i join members m on m.id = i.member_id
    where i.org_id = ${ctx.orgId} and i.issued_on between ${from} and ${to} ${br(ctx, "i.branch_id")}
    order by i.number`);
}

export async function dashboard(ctx: SCtx) {
  const t = today();
  const ms = monthStart(t);
  const [counts] = await db.execute<{ active: string; expiring: string; lapsed30: string; frozen: string; checkins_today: string; month_revenue: string; open_leads: string; followups_due: string; renew_value: string }>(sql`
    with cur as (
      select distinct on (x.member_id) x.member_id, x.end_date, x.status, x.price_paise - x.discount_paise as value
      from memberships x join members m on m.id = x.member_id
      where x.org_id = ${ctx.orgId} and x.status <> 'cancelled' ${br(ctx, "m.branch_id")}
      order by x.member_id, x.end_date desc)
    select
      count(*) filter (where status = 'active' and end_date >= ${t}) as active,
      count(*) filter (where status = 'active' and end_date between ${t} and ${addDays(t, ctx.org.reminderDays)}) as expiring,
      count(*) filter (where status = 'active' and end_date < ${t} and end_date >= ${addDays(t, -30)}) as lapsed30,
      count(*) filter (where status = 'frozen') as frozen,
      coalesce(sum(value) filter (where status = 'active' and end_date between ${t} and ${addDays(t, ctx.org.reminderDays)}),0) as renew_value,
      (select count(*) from checkins where org_id = ${ctx.orgId} and day = ${t} ${br(ctx)}) as checkins_today,
      (select coalesce(sum(amount_paise),0) from payments where org_id = ${ctx.orgId} and paid_on >= ${ms} ${br(ctx)}) as month_revenue,
      (select count(*) from leads where org_id = ${ctx.orgId} and stage in ('new','contacted','trial') ${br(ctx)}) as open_leads,
      (select count(*) from leads where org_id = ${ctx.orgId} and stage in ('new','contacted','trial') and follow_up_on <= ${t} ${br(ctx)}) as followups_due
    from cur`);
  const [dues] = await db.execute<{ due: string }>(sql`
    select coalesce(sum(i.total_paise),0) - coalesce((select sum(y.amount_paise) from payments y join members m2 on m2.id = y.member_id where y.org_id = ${ctx.orgId} ${br(ctx, "m2.branch_id")}),0) as due
    from invoices i join members m on m.id = i.member_id where i.org_id = ${ctx.orgId} ${br(ctx, "m.branch_id")}`);
  const expiring = await db.execute<{ id: string; name: string; phone: string; code: string; end_date: string; plan: string }>(sql`
    select m.id, m.name, m.phone, m.code, cur.end_date::text, p.name as plan from members m
    join lateral (select * from memberships x where x.member_id = m.id and x.status <> 'cancelled' order by x.end_date desc limit 1) cur on true
    join plans p on p.id = cur.plan_id
    where m.org_id = ${ctx.orgId} and cur.status = 'active' and cur.end_date between ${addDays(t, -7)} and ${addDays(t, ctx.org.reminderDays)} ${br(ctx, "m.branch_id")}
    order by cur.end_date limit 12`);
  const followups = await db.execute<{ id: string; name: string; phone: string; stage: string; source: string; follow_up_on: string }>(sql`
    select id, name, phone, stage, source, follow_up_on::text from leads
    where org_id = ${ctx.orgId} and stage in ('new','contacted','trial') and follow_up_on <= ${t} ${br(ctx)}
    order by follow_up_on limit 8`);
  const n = (k: keyof typeof counts) => Number(counts?.[k] ?? 0);
  return {
    active: n("active"), expiring: n("expiring"), lapsed30: n("lapsed30"), frozen: n("frozen"), renewValue: n("renew_value"),
    checkinsToday: n("checkins_today"), monthRevenue: n("month_revenue"), openLeads: n("open_leads"), followupsDue: n("followups_due"),
    dues: Number(dues?.due ?? 0), expiringList: expiring, followups, revenue: await revenueByMonth(ctx, 6),
  };
}

export async function reports(ctx: SCtx) {
  const t = today();
  const d90 = addDays(t, -90), d28 = addDays(t, -27), d60 = addDays(t, -60);
  const [byPlan, byMode, byHour, byWeekday, joins, renewal, idle] = await Promise.all([
    db.execute<{ plan: string; total: string }>(sql`
      select coalesce(p.name,'Other') as plan, sum(y.amount_paise) as total from payments y
      join invoices i on i.id = y.invoice_id left join memberships ms on ms.id = i.membership_id left join plans p on p.id = ms.plan_id
      where y.org_id = ${ctx.orgId} and y.paid_on >= ${d90} ${br(ctx, "y.branch_id")} group by 1 order by 2 desc`),
    db.execute<{ mode: string; total: string }>(sql`
      select mode, sum(amount_paise) as total from payments where org_id = ${ctx.orgId} and paid_on >= ${d90} ${br(ctx)} group by 1 order by 2 desc`),
    db.execute<{ h: number; n: string }>(sql`
      select extract(hour from at at time zone ${TZ})::int as h, count(*) as n from checkins
      where org_id = ${ctx.orgId} and day >= ${d28} ${br(ctx)} group by 1 order by 1`),
    db.execute<{ wd: number; n: string }>(sql`
      select extract(dow from day)::int as wd, count(*) as n from checkins where org_id = ${ctx.orgId} and day >= ${d28} ${br(ctx)} group by 1`),
    db.execute<{ m: string; n: string }>(sql`
      select to_char(joined_on,'YYYY-MM') as m, count(*) as n from members where org_id = ${ctx.orgId} and joined_on >= ${addDays(t, -186)} ${br(ctx)} group by 1 order by 1`),
    // Of the memberships that ended in the last 60 days, how many have a newer one?
    db.execute<{ ended: string; renewed: string }>(sql`
      select count(*) as ended, count(*) filter (where exists (
        select 1 from memberships n where n.member_id = x.member_id and n.start_date > x.start_date and n.status <> 'cancelled')) as renewed
      from memberships x join members m on m.id = x.member_id
      where x.org_id = ${ctx.orgId} and x.end_date between ${d60} and ${addDays(t, -1)} ${br(ctx, "m.branch_id")}`),
    db.execute<{ id: string; name: string; phone: string; code: string; last_visit: string | null }>(sql`
      select m.id, m.name, m.phone, m.code, (select max(day)::text from checkins c where c.member_id = m.id) as last_visit
      from members m join lateral (select * from memberships x where x.member_id = m.id and x.status <> 'cancelled' order by x.end_date desc limit 1) cur on true
      where m.org_id = ${ctx.orgId} and cur.status = 'active' and cur.end_date >= ${t} and cur.start_date <= ${addDays(t, -14)} ${br(ctx, "m.branch_id")}
        and not exists (select 1 from checkins c where c.member_id = m.id and c.day >= ${addDays(t, -14)})
      order by last_visit nulls first limit 50`),
  ]);
  return {
    byPlan: byPlan.map((r) => ({ label: r.plan, v: Number(r.total) })),
    byMode: byMode.map((r) => ({ label: r.mode, v: Number(r.total) })),
    byHour: byHour.map((r) => ({ h: r.h, v: Number(r.n) / 28 })),
    byWeekday: [1, 2, 3, 4, 5, 6, 0].map((wd) => ({ wd, v: Number(byWeekday.find((r) => r.wd === wd)?.n ?? 0) / 4 })),
    joins: joins.map((r) => ({ m: r.m, v: Number(r.n) })),
    renewal: { ended: Number(renewal[0]?.ended ?? 0), renewed: Number(renewal[0]?.renewed ?? 0) },
    idle,
  };
}
