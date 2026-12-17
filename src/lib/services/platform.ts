import { asc, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { addDays, financialYear, fmtDate, today } from "@/lib/dates";
import { gstSplit } from "@/lib/money";
import { gymStatus, mrrPaise, yearPrice, type GymStatus } from "@/lib/subscription";
import { UserError } from "./core";
import { createGym } from "./gym";

export type AdminCtx = { adminId: string; name: string; email: string };
export type SaasPlan = typeof schema.saasPlans.$inferSelect;

export const DEFAULT_SAAS_PLANS = [
  { name: "Free", monthPaise: 0, memberLimit: 25, staffLimit: 1, sort: 0, features: ["Up to 25 members", "Members, renewals and GST invoices", "Check-in and member app", "1 login"] },
  { name: "Starter", monthPaise: 69900, memberLimit: 150, staffLimit: 3, sort: 1, features: ["Up to 150 members", "Member app with QR check-in and UPI", "WhatsApp autopilot", "Excel import", "3 staff logins"] },
  { name: "Growth", monthPaise: 149900, memberLimit: 500, staffLimit: 8, sort: 2, isDefault: true, features: ["Everything in Starter", "Up to 500 members", "Classes, bookings and waitlists", "Leads, workouts and diet plans", "Expenses and profit reports", "8 staff logins"] },
  { name: "Pro", monthPaise: 299900, memberLimit: null, staffLimit: null, sort: 3, features: ["Everything in Growth", "Unlimited members and staff", "WhatsApp Business API sending", "Priority support"] },
];

/** A gym on a free plan never runs out: it is paid up indefinitely. */
export const FREE_FOREVER = "2099-12-31";

export async function adminAudit(admin: AdminCtx | null, orgId: string | null, action: string, data?: unknown) {
  await db.insert(schema.adminAudit).values({ adminId: admin?.adminId ?? null, orgId, action, data: data ?? null });
}

export async function getPlatform() {
  const [p] = await db.select().from(schema.platformSettings).where(eq(schema.platformSettings.id, 1));
  if (p) return p;
  const [n] = await db.insert(schema.platformSettings).values({ id: 1 }).onConflictDoNothing().returning();
  return n ?? (await db.select().from(schema.platformSettings).where(eq(schema.platformSettings.id, 1)))[0];
}

export async function updatePlatform(admin: AdminCtx, input: Partial<typeof schema.platformSettings.$inferInsert>) {
  const gstin = input.gstin?.trim().toUpperCase() || null;
  if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) throw new UserError("That GSTIN doesn't look right.");
  await getPlatform();
  await db.update(schema.platformSettings).set({ ...input, gstin, stateCode: gstin ? gstin.slice(0, 2) : null }).where(eq(schema.platformSettings.id, 1));
  await adminAudit(admin, null, "platform.updated");
}

export const listSaasPlans = () => db.select().from(schema.saasPlans).orderBy(asc(schema.saasPlans.sort), asc(schema.saasPlans.monthPaise));

export async function ensureSaasPlans() {
  const existing = await listSaasPlans();
  if (existing.length) return existing;
  await db.insert(schema.saasPlans).values(DEFAULT_SAAS_PLANS);
  return listSaasPlans();
}

export async function saveSaasPlan(admin: AdminCtx, p: { id?: string; name: string; monthPaise: number; yearPaise?: number | null; memberLimit: number | null; staffLimit: number | null; features: string[]; active?: boolean; isDefault?: boolean }) {
  if (p.monthPaise < 0) throw new UserError("Price can't be negative.");
  await db.transaction(async (tx) => {
    if (p.isDefault) await tx.update(schema.saasPlans).set({ isDefault: false });
    const values = { name: p.name, monthPaise: p.monthPaise, yearPaise: p.yearPaise ?? null, memberLimit: p.memberLimit, staffLimit: p.staffLimit, features: p.features, active: p.active ?? true, ...(p.isDefault ? { isDefault: true } : {}) };
    if (p.id) await tx.update(schema.saasPlans).set(values).where(eq(schema.saasPlans.id, p.id));
    else await tx.insert(schema.saasPlans).values({ ...values, sort: 99 });
  });
  await adminAudit(admin, null, "saas_plan.saved", { name: p.name, monthPaise: p.monthPaise });
}

/** Called on self sign-up and on admin onboarding: puts a new gym on a free trial of the default plan. */
export async function startTrial(orgId: string, opts: { planId?: string | null; trialDays?: number; city?: string | null } = {}) {
  const [plans, platform] = await Promise.all([ensureSaasPlans(), getPlatform()]);
  const plan = plans.find((p) => p.id === opts.planId) ?? plans.find((p) => p.isDefault) ?? plans[0];
  const days = opts.trialDays ?? platform.trialDays;
  await db.update(schema.orgs).set({ saasPlanId: plan.id, trialEndsOn: addDays(today(), days), city: opts.city ?? null }).where(eq(schema.orgs.id, orgId));
}

export type GymRow = {
  id: string; name: string; city: string | null; createdAt: Date; status: GymStatus; plan: SaasPlan | null; cycle: string;
  trialEndsOn: string | null; paidUntil: string | null; owner: string | null; ownerEmail: string | null; ownerPhone: string | null;
  members: number; staff: number; checkins30: number; lastActive: string | null; mrr: number;
};

export async function listGyms(opts: { q?: string; status?: string } = {}): Promise<GymRow[]> {
  const t = today();
  const [platform, plans] = await Promise.all([getPlatform(), listSaasPlans()]);
  const q = (opts.q || "").trim();
  const rows = await db.execute<{
    id: string; name: string; city: string | null; created_at: Date; saas_plan_id: string | null; billing_cycle: string; trial_ends_on: string | null;
    paid_until: string | null; suspended: boolean; owner: string | null; owner_email: string | null; owner_phone: string | null;
    members: string; staff: string; checkins30: string; last_active: string | null;
  }>(sql`
    select o.id, o.name, o.city, o.created_at, o.saas_plan_id, o.billing_cycle, o.trial_ends_on::text, o.paid_until::text, o.suspended,
      ow.name as owner, ow.email as owner_email, ow.phone as owner_phone,
      (select count(distinct ms.member_id) from memberships ms where ms.org_id = o.id and ms.status = 'active' and ms.end_date >= ${t}) as members,
      (select count(*) from users u where u.org_id = o.id and u.active) as staff,
      (select count(*) from checkins c where c.org_id = o.id and c.day > ${addDays(t, -30)}) as checkins30,
      greatest((select max(day) from checkins c where c.org_id = o.id), (select max(s.created_at)::date from sessions s join users u on u.id = s.user_id where u.org_id = o.id and s.support_admin_id is null))::text as last_active
    from orgs o
    left join lateral (select name, email, phone from users u where u.org_id = o.id and u.role = 'owner' order by created_at limit 1) ow on true
    ${q ? sql`where o.name ilike ${"%" + q + "%"} or o.city ilike ${"%" + q + "%"} or ow.name ilike ${"%" + q + "%"} or ow.email ilike ${"%" + q + "%"} or ow.phone like ${"%" + q + "%"}` : sql``}
    order by o.created_at desc`);
  const out = rows.map((r) => {
    const status = gymStatus({ suspended: r.suspended, trialEndsOn: r.trial_ends_on, paidUntil: r.paid_until }, t, platform.graceDays);
    const plan = plans.find((p) => p.id === r.saas_plan_id) ?? null;
    return {
      id: r.id, name: r.name, city: r.city, createdAt: r.created_at, status, plan, cycle: r.billing_cycle, trialEndsOn: r.trial_ends_on, paidUntil: r.paid_until,
      owner: r.owner, ownerEmail: r.owner_email, ownerPhone: r.owner_phone, members: Number(r.members), staff: Number(r.staff),
      checkins30: Number(r.checkins30), lastActive: r.last_active, mrr: mrrPaise(plan, r.billing_cycle, status),
    };
  });
  return opts.status && opts.status !== "all" ? out.filter((g) => g.status === opts.status) : out;
}

export async function gymDetail(orgId: string) {
  const [g] = (await listGyms()).filter((x) => x.id === orgId);
  if (!g) return null;
  const [invoices, audit, staff] = await Promise.all([
    db.select().from(schema.saasInvoices).where(eq(schema.saasInvoices.orgId, orgId)).orderBy(desc(schema.saasInvoices.issuedOn), desc(schema.saasInvoices.number)),
    db.execute<{ action: string; data: unknown; at: Date; admin: string | null }>(sql`
      select a.action, a.data, a.at, p.name as admin from admin_audit a left join platform_admins p on p.id = a.admin_id
      where a.org_id = ${orgId} order by a.at desc limit 30`),
    db.select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, role: schema.users.role, active: schema.users.active }).from(schema.users).where(eq(schema.users.orgId, orgId)),
  ]);
  return { gym: g, invoices, audit, staff };
}

export async function onboardGym(admin: AdminCtx, input: { gymName: string; city?: string; ownerName: string; email: string; phone?: string; passwordHash: string; planId?: string | null; trialDays?: number }) {
  const { org, owner } = await createGym({ gymName: input.gymName, ownerName: input.ownerName, email: input.email, phone: input.phone, passwordHash: input.passwordHash });
  await startTrial(org.id, { planId: input.planId, trialDays: input.trialDays, city: input.city || null });
  await adminAudit(admin, org.id, "gym.onboarded", { owner: owner.email, trialDays: input.trialDays });
  return org;
}

export async function setGymPlan(admin: AdminCtx | null, orgId: string, planId: string, cycle: "monthly" | "annual") {
  const [p] = await db.select().from(schema.saasPlans).where(eq(schema.saasPlans.id, planId));
  if (!p) throw new UserError("Pick a plan.");
  const [o] = await db.select().from(schema.orgs).where(eq(schema.orgs.id, orgId));
  if (!o) throw new UserError("Gym not found.");
  if (p.monthPaise === 0 && p.memberLimit != null && (await activeMemberCount(orgId)) > p.memberLimit) {
    throw new UserError(`This gym has more than ${p.memberLimit} active members, so it can't use the ${p.name} plan.`);
  }
  // Free plan: never expires. Leaving it: the gym pays from today.
  const paidUntil = p.monthPaise === 0 ? FREE_FOREVER : o.paidUntil === FREE_FOREVER ? addDays(today(), -1) : o.paidUntil;
  await db.update(schema.orgs).set({ saasPlanId: planId, billingCycle: cycle, paidUntil }).where(eq(schema.orgs.id, orgId));
  await adminAudit(admin, orgId, "gym.plan_changed", { plan: p.name, cycle });
}

export async function extendTrial(admin: AdminCtx, orgId: string, days: number) {
  const [o] = await db.select().from(schema.orgs).where(eq(schema.orgs.id, orgId));
  if (!o) throw new UserError("Gym not found.");
  if (o.paidUntil) throw new UserError("This gym has already paid; extend its paid-until date by recording a payment instead.");
  const base = o.trialEndsOn && o.trialEndsOn >= today() ? o.trialEndsOn : today();
  const until = addDays(base, days);
  await db.update(schema.orgs).set({ trialEndsOn: until }).where(eq(schema.orgs.id, orgId));
  await adminAudit(admin, orgId, "gym.trial_extended", { until });
}

export async function setSuspended(admin: AdminCtx, orgId: string, suspended: boolean, reason?: string | null) {
  await db.update(schema.orgs).set({ suspended, suspendedReason: suspended ? reason || null : null }).where(eq(schema.orgs.id, orgId));
  if (suspended) {
    // Sign everyone at that gym out now.
    await db.execute(sql`delete from sessions where user_id in (select id from users where org_id = ${orgId})`);
  }
  await adminAudit(admin, orgId, suspended ? "gym.suspended" : "gym.reactivated", { reason });
}

/**
 * Record a subscription payment from a gym: raises a GST invoice from the platform and
 * moves the gym's paid-until date forward by one billing period.
 */
export async function recordSaasPayment(admin: AdminCtx, orgId: string, input: { mode: string; reference?: string | null; amountPaise?: number | null }) {
  return db.transaction(async (tx) => {
    const [o] = await tx.select().from(schema.orgs).where(eq(schema.orgs.id, orgId)).for("update");
    if (!o) throw new UserError("Gym not found.");
    const [plan] = o.saasPlanId ? await tx.select().from(schema.saasPlans).where(eq(schema.saasPlans.id, o.saasPlanId)) : [];
    if (!plan) throw new UserError("Give this gym a plan first.");
    const [platform] = await tx.select().from(schema.platformSettings).where(eq(schema.platformSettings.id, 1));
    const t = today();
    const annual = o.billingCycle === "annual";
    const price = input.amountPaise ?? (annual ? yearPrice(plan) : plan.monthPaise);
    if (price <= 0) throw new UserError("Enter an amount above zero.");
    const start = o.paidUntil && o.paidUntil >= t ? addDays(o.paidUntil, 1) : t;
    const end = addDays(start, (annual ? 365 : 30) - 1);
    const interState = !!(platform?.stateCode && o.stateCode && platform.stateCode !== o.stateCode);
    const g = gstSplit(price, 18, { inclusive: true, interState });
    const fy = financialYear(t);
    const [{ last }] = await tx.execute<{ last: number }>(sql`
      insert into saas_counters (fy, last) values (${fy}, 1) on conflict (fy) do update set last = saas_counters.last + 1 returning last`);
    const number = `GD/${fy}/${String(last).padStart(5, "0")}`;
    const [inv] = await tx.insert(schema.saasInvoices).values({
      orgId, planId: plan.id, number, issuedOn: t, periodStart: start, periodEnd: end,
      description: `Gym Desk ${plan.name} plan, ${annual ? "annual" : "monthly"}, ${fmtDate(start)} to ${fmtDate(end)}`,
      taxablePaise: g.taxable, cgstPaise: g.cgst, sgstPaise: g.sgst, igstPaise: g.igst, totalPaise: g.total,
      mode: input.mode, reference: input.reference || null, recordedBy: admin.adminId,
    }).returning();
    await tx.update(schema.orgs).set({ paidUntil: end, suspended: false, suspendedReason: null }).where(eq(schema.orgs.id, orgId));
    await tx.insert(schema.adminAudit).values({ adminId: admin.adminId, orgId, action: "gym.payment_recorded", data: { number, total: g.total, until: end } });
    return inv;
  });
}

export async function saasInvoice(id: string) {
  const [inv] = await db.select().from(schema.saasInvoices).where(eq(schema.saasInvoices.id, id));
  if (!inv) return null;
  const [org] = await db.select().from(schema.orgs).where(eq(schema.orgs.id, inv.orgId));
  return { inv, org, platform: await getPlatform() };
}

export async function listSaasInvoices(limit = 200) {
  return db.execute<{ id: string; number: string; issued_on: string; total_paise: number; mode: string; gym: string; org_id: string; plan: string | null }>(sql`
    select i.id, i.number, i.issued_on::text, i.total_paise, i.mode, o.name as gym, o.id as org_id, p.name as plan
    from saas_invoices i join orgs o on o.id = i.org_id left join saas_plans p on p.id = i.plan_id
    order by i.issued_on desc, i.number desc limit ${limit}`);
}

export async function platformOverview() {
  const t = today();
  const gyms = await listGyms();
  const months: { key: string; label: string; total: number; signups: number }[] = [];
  const [y, m] = t.split("-").map(Number);
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    months.push({ key: d.toISOString().slice(0, 7), label: d.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" }), total: 0, signups: 0 });
  }
  const rev = await db.execute<{ m: string; total: string }>(sql`
    select to_char(issued_on,'YYYY-MM') as m, sum(total_paise) as total from saas_invoices where issued_on >= ${months[0].key + "-01"} group by 1`);
  for (const r of rev) { const x = months.find((mm) => mm.key === r.m); if (x) x.total = Number(r.total); }
  for (const g of gyms) { const k = new Date(g.createdAt).toISOString().slice(0, 7); const x = months.find((mm) => mm.key === k); if (x) x.signups++; }
  const by = (s: GymStatus) => gyms.filter((g) => g.status === s);
  return {
    gyms, months,
    mrr: gyms.reduce((s, g) => s + g.mrr, 0),
    count: { total: gyms.length, active: by("active").length, trial: by("trial").length, pastDue: by("past_due").length + by("locked").length, suspended: by("suspended").length, trialEnded: by("trial_ended").length },
    members: gyms.reduce((s, g) => s + g.members, 0),
    checkins30: gyms.reduce((s, g) => s + g.checkins30, 0),
    trialsEnding: by("trial").filter((g) => g.trialEndsOn! <= addDays(t, 7)).sort((a, b) => a.trialEndsOn!.localeCompare(b.trialEndsOn!)),
    overdue: [...by("past_due"), ...by("locked"), ...by("trial_ended")],
  };
}

/** Plan limits for a gym, used when adding members or staff. */
export async function gymLimits(orgId: string) {
  const r = await db.execute<{ member_limit: number | null; staff_limit: number | null; plan: string | null }>(sql`
    select p.member_limit, p.staff_limit, p.name as plan from orgs o left join saas_plans p on p.id = o.saas_plan_id where o.id = ${orgId}`);
  return { memberLimit: r[0]?.member_limit ?? null, staffLimit: r[0]?.staff_limit ?? null, plan: r[0]?.plan ?? null };
}

export async function activeMemberCount(orgId: string) {
  const [r] = await db.execute<{ n: string }>(sql`
    select count(distinct member_id) as n from memberships where org_id = ${orgId} and status in ('active','frozen') and end_date >= ${today()}`);
  return Number(r.n);
}


/** After the trial, a small gym can carry on for free instead of being locked. */
export async function chooseFreePlan(orgId: string) {
  const free = (await listSaasPlans()).find((p) => p.monthPaise === 0 && p.active);
  if (!free) throw new UserError("There is no free plan right now. Contact support.");
  await setGymPlan(null, orgId, free.id, "monthly");
  return free;
}

export async function freePlanFor(orgId: string) {
  const free = (await listSaasPlans()).find((p) => p.monthPaise === 0 && p.active);
  if (!free) return null;
  const n = await activeMemberCount(orgId);
  return { plan: free, fits: free.memberLimit == null || n <= free.memberLimit, members: n };
}
