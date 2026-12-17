import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { addDays, financialYear, today, weekday } from "@/lib/dates";
import { collectDue, freeze, memberDue, unfreeze, currentMembership, UserError, type SCtx } from "@/lib/services/core";
import { createGym, listPlans, addStaff } from "@/lib/services/gym";
import { createMember, listMembers, memberProfile, renew } from "@/lib/services/members";
import { checkIn } from "@/lib/services/checkin";
import { book, cancelBooking, classDay, createClass } from "@/lib/services/classes";
import { createLead, getLead } from "@/lib/services/leads";
import { dashboard, reports } from "@/lib/services/reports";
import { extendTrial, gymLimits, listGyms, onboardGym, platformOverview, recordSaasPayment, saveSaasPlan, setSuspended, startTrial, listSaasPlans } from "@/lib/services/platform";
import { gymStatus } from "@/lib/subscription";

let A: SCtx, B: SCtx, monthly: string, quarterly: string;
const T = today();

async function ctxFor(email: string): Promise<SCtx> {
  const [u] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  const [org] = await db.select().from(schema.orgs).where(eq(schema.orgs.id, u.orgId));
  return { orgId: org.id, userId: u.id, role: u.role, org };
}

beforeAll(async () => {
  const a = await createGym({ gymName: "Gym A", ownerName: "Owner A", email: "a@test.dev", passwordHash: "x" });
  const b = await createGym({ gymName: "Gym B", ownerName: "Owner B", email: "b@test.dev", passwordHash: "x" });
  await startTrial(a.org.id); await startTrial(b.org.id);
  A = await ctxFor("a@test.dev"); B = await ctxFor("b@test.dev");
  const plans = await listPlans(A);
  monthly = plans.find((p) => p.name === "Monthly")!.id;
  quarterly = plans.find((p) => p.name === "Quarterly")!.id;
});
afterAll(async () => { /* pool closes with the process */ });

describe("members and billing", () => {
  it("adds a member with a plan, a numbered GST invoice and dues for the unpaid part", async () => {
    const { member, invoiceId } = await createMember(A, { name: "Asha Rao", phone: "9000000001", planId: monthly, paidPaise: 100000, mode: "upi" });
    expect(member.code).toBe("M1001");
    const [inv] = await db.select().from(schema.invoices).where(eq(schema.invoices.id, invoiceId!));
    expect(inv.number).toBe(`INV/${financialYear(T)}/00001`);
    expect(inv.taxablePaise + inv.cgstPaise + inv.sgstPaise).toBe(150000);
    expect(await memberDue(db, A, member.id)).toBe(50000);
    const ms = await currentMembership(db, A, member.id);
    expect(ms!.startDate).toBe(T);
    expect(ms!.endDate).toBe(addDays(T, 29));
  });

  it("refuses a second member with the same mobile number", async () => {
    await expect(createMember(A, { name: "Dup", phone: "9000000001" })).rejects.toThrow(UserError);
  });

  it("renews from the day after the current plan ends and keeps invoice numbers gapless", async () => {
    const [m] = await listMembers(A, { q: "Asha" });
    const { invoice } = await renew(A, m.id, { planId: quarterly, paidPaise: 400000, mode: "cash" });
    expect(invoice.number).toBe(`INV/${financialYear(T)}/00002`);
    const ms = await currentMembership(db, A, m.id);
    expect(ms!.startDate).toBe(addDays(T, 30));
    expect(ms!.endDate).toBe(addDays(T, 30 + 89));
  });

  it("only lets owners and managers give discounts", async () => {
    const fd = await addStaff(A, { name: "Desk", email: "desk@test.dev", role: "front_desk", passwordHash: "x" });
    const deskCtx: SCtx = { ...A, userId: fd.id, role: "front_desk" };
    const [m] = await listMembers(A, { q: "Asha" });
    await expect(renew(deskCtx, m.id, { planId: monthly, discountPaise: 10000, paidPaise: 0, mode: "upi" })).rejects.toThrow(/discount/);
  });

  it("collects dues against open invoices and refuses overpayment", async () => {
    const [m] = await listMembers(A, { q: "Asha" });
    await expect(collectDue(A, m.id, 999999, "upi")).rejects.toThrow(/more than/);
    await collectDue(A, m.id, 50000, "upi");
    expect(await memberDue(db, A, m.id)).toBe(0);
  });

  it("freezing then unfreezing pushes the end date out by the frozen days", async () => {
    const { member } = await createMember(A, { name: "Ravi K", phone: "9000000002", planId: monthly, paidPaise: 150000, mode: "upi" });
    await freeze(A, member.id);
    const frozen = await currentMembership(db, A, member.id);
    expect(frozen!.status).toBe("frozen");
    // pretend it was frozen 5 days ago
    await db.update(schema.memberships).set({ frozenOn: addDays(T, -5) }).where(eq(schema.memberships.id, frozen!.id));
    await unfreeze(A, member.id);
    const after = await currentMembership(db, A, member.id);
    expect(after!.status).toBe("active");
    expect(after!.endDate).toBe(addDays(frozen!.endDate, 5));
  });
});

describe("check-in", () => {
  it("lets a paid-up member in once a day, by code or phone", async () => {
    const r1 = await checkIn(A, "m1002");
    expect(r1.kind).toBe("ok");
    const r2 = await checkIn(A, "90000 00002");
    expect(r2.kind === "ok" && r2.already).toBeTruthy();
  });
  it("turns away an expired member and says why", async () => {
    const { member } = await createMember(A, { name: "Old Timer", phone: "9000000003", planId: monthly, startDate: addDays(T, -60), paidPaise: 150000, mode: "cash" });
    const r = await checkIn(A, member.code);
    expect(r.kind).toBe("denied");
    expect(r.kind === "denied" && r.reason).toMatch(/ended/);
  });
  it("reports unknown members", async () => {
    expect((await checkIn(A, "M9999")).kind).toBe("not_found");
  });
});

describe("classes", () => {
  it("fills a class, then waitlists, and promotes the waitlist when someone cancels", async () => {
    const day = addDays(T, 1);
    const cls = await createClass(A, { name: "HIIT", weekdays: [weekday(day)], startTime: "07:00", durationMin: 45, capacity: 1 });
    const [m1, m2] = await listMembers(A, { q: "" }).then((l) => l.filter((x) => x.status === "active" || x.status === "expiring"));
    expect(await book(A, cls.id, m1.id, day)).toBe("booked");
    expect(await book(A, cls.id, m2.id, day)).toBe("waitlist");
    const before = await classDay(A, cls.id, day);
    await cancelBooking(A, before!.list.find((x) => x.member_id === m1.id)!.id);
    const after = await classDay(A, cls.id, day);
    expect(after!.list.find((x) => x.member_id === m2.id)!.status).toBe("booked");
  });
});

describe("leads", () => {
  it("marks a lead as joined when it is converted into a member", async () => {
    const lead = await createLead(A, { name: "Neha S", phone: "9000000010", source: "Instagram" });
    await createMember(A, { name: "Neha S", phone: "9000000010", planId: monthly, paidPaise: 150000, mode: "upi", leadId: lead.id });
    const l = await getLead(A, lead.id);
    expect(l!.stage).toBe("won");
    expect(l!.convertedMemberId).toBeTruthy();
  });
});

describe("keeping gyms apart", () => {
  it("never shows one gym's members, profiles or check-ins to another", async () => {
    const [aMember] = await listMembers(A, { q: "Asha" });
    expect(await listMembers(B, {})).toHaveLength(0);
    expect(await memberProfile(B, aMember.id)).toBeNull();
    expect((await checkIn(B, aMember.code)).kind).toBe("not_found");
    await expect(collectDue(B, aMember.id, 100, "upi")).rejects.toThrow(/not found/i);
  });
  it("numbers invoices separately per gym", async () => {
    const { invoiceId } = await createMember(B, { name: "Bina", phone: "9000000001", planId: (await listPlans(B))[0].id, paidPaise: 0, mode: "upi" });
    const [inv] = await db.select().from(schema.invoices).where(eq(schema.invoices.id, invoiceId!));
    expect(inv.number.endsWith("/00001")).toBe(true);
  });
});

describe("dashboard and reports", () => {
  it("adds up this month's collections and dues", async () => {
    const d = await dashboard(A);
    expect(d.monthRevenue).toBe(100000 + 400000 + 50000 + 150000 + 150000 + 150000);
    expect(d.checkinsToday).toBe(1);
    const r = await reports(A);
    expect(r.byMode.length).toBeGreaterThan(0);
  });
});

describe("Super Admin", () => {
  const admin = { adminId: null as unknown as string, name: "Admin", email: "admin@test.dev" };
  beforeAll(async () => {
    const [a] = await db.insert(schema.platformAdmins).values({ name: "Admin", email: "admin@test.dev", passwordHash: "x" }).returning();
    admin.adminId = a.id;
  });

  it("puts new gyms on a free trial of the default plan", async () => {
    const [o] = await db.select().from(schema.orgs).where(eq(schema.orgs.id, A.orgId));
    expect(o.trialEndsOn).toBe(addDays(T, 14));
    expect((await listSaasPlans()).find((p) => p.id === o.saasPlanId)!.isDefault).toBe(true);
    expect(gymStatus(o, T, 7)).toBe("trial");
  });

  it("works out trial, active, due, locked and suspended", () => {
    const base = { suspended: false, trialEndsOn: null, paidUntil: null };
    expect(gymStatus({ ...base, trialEndsOn: addDays(T, -1) }, T, 7)).toBe("trial_ended");
    expect(gymStatus({ ...base, paidUntil: T }, T, 7)).toBe("active");
    expect(gymStatus({ ...base, paidUntil: addDays(T, -3) }, T, 7)).toBe("past_due");
    expect(gymStatus({ ...base, paidUntil: addDays(T, -8) }, T, 7)).toBe("locked");
    expect(gymStatus({ ...base, paidUntil: addDays(T, 30), suspended: true }, T, 7)).toBe("suspended");
  });

  it("onboards a gym with its own owner login and trial", async () => {
    const plans = await listSaasPlans();
    const org = await onboardGym(admin, { gymName: "Gym C", city: "Pune", ownerName: "Owner C", email: "c@test.dev", passwordHash: "x", planId: plans[0].id, trialDays: 30 });
    const g = (await listGyms()).find((x) => x.id === org.id)!;
    expect(g.status).toBe("trial");
    expect(g.trialEndsOn).toBe(addDays(T, 30));
    expect(g.ownerEmail).toBe("c@test.dev");
    await extendTrial(admin, org.id, 7);
    expect((await listGyms()).find((x) => x.id === org.id)!.trialEndsOn).toBe(addDays(T, 37));
  });

  it("records a subscription payment as a GST invoice and moves paid-until forward", async () => {
    const inv = await recordSaasPayment(admin, B.orgId, { mode: "UPI" });
    expect(inv.taxablePaise + inv.cgstPaise + inv.sgstPaise + inv.igstPaise).toBe(inv.totalPaise);
    expect(inv.periodEnd).toBe(addDays(T, 29));
    const inv2 = await recordSaasPayment(admin, B.orgId, { mode: "UPI" });
    expect(inv2.periodStart).toBe(addDays(T, 30));
    expect(Number(inv2.number.slice(-5))).toBe(Number(inv.number.slice(-5)) + 1);
    expect((await listGyms()).find((x) => x.id === B.orgId)!.status).toBe("active");
  });

  it("suspending a gym signs its staff out", async () => {
    const [u] = await db.select().from(schema.users).where(eq(schema.users.orgId, B.orgId));
    await db.insert(schema.sessions).values({ tokenHash: "t-" + u.id, userId: u.id, expiresAt: new Date(Date.now() + 1e7) });
    await setSuspended(admin, B.orgId, true, "test");
    expect(await db.select().from(schema.sessions).where(eq(schema.sessions.userId, u.id))).toHaveLength(0);
    expect((await listGyms()).find((x) => x.id === B.orgId)!.status).toBe("suspended");
    await setSuspended(admin, B.orgId, false);
  });

  it("enforces the plan's member limit", async () => {
    const plans = await listSaasPlans();
    const tiny = plans.find((p) => p.monthPaise > 0)!;
    await saveSaasPlan(admin, { id: tiny.id, name: tiny.name, monthPaise: tiny.monthPaise, memberLimit: 1, staffLimit: null, features: [] });
    await db.update(schema.orgs).set({ saasPlanId: tiny.id }).where(eq(schema.orgs.id, B.orgId));
    expect((await gymLimits(B.orgId)).memberLimit).toBe(1);
    await expect(createMember(B, { name: "Second", phone: "9000000099", planId: (await listPlans(B))[0].id, paidPaise: 0, mode: "upi" })).rejects.toThrow(/allows 1 active member/);
  });

  it("adds up the platform overview", async () => {
    const o = await platformOverview();
    expect(o.count.total).toBe(3);
    expect(o.mrr).toBeGreaterThan(0);
    expect(o.members).toBeGreaterThan(0);
  });
});
