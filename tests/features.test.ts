import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { addDays, financialYear, today } from "@/lib/dates";
import { memberDue, type SCtx } from "@/lib/services/core";
import { createGym, listPlans } from "@/lib/services/gym";
import { createMember } from "@/lib/services/members";
import { chooseFreePlan, ensureSaasPlans, startTrial } from "@/lib/services/platform";
import { commitImport, parseCsv, parseDate, previewImport } from "@/lib/services/importer";
import { decideClaim, doorCheckin, pendingClaims, portalBook, portalClaim, portalHome, upiLink } from "@/lib/services/portal";
import { addMeasurement, listMeasurements, listTemplates } from "@/lib/services/progress";
import { addExpense, profitByMonth } from "@/lib/services/expenses";
import { gstRegister } from "@/lib/services/reports";
import { createClass } from "@/lib/services/classes";
import { gymStatus } from "@/lib/subscription";

const T = today();
let G: SCtx;
const reload = async () => { G.org = (await db.select().from(schema.orgs).where(eq(schema.orgs.id, G.orgId)))[0]; };

beforeAll(async () => {
  await ensureSaasPlans();
  const g = await createGym({ gymName: "Feature Gym", ownerName: "Owner F", email: "f@feat.dev", passwordHash: "x" });
  await startTrial(g.org.id);
  const o = (await db.select().from(schema.orgs).where(eq(schema.orgs.id, g.org.id)))[0];
  G = { orgId: o.id, userId: g.owner.id, role: "owner", org: o };
  await db.update(schema.orgs).set({ upiId: "feature@upi" }).where(eq(schema.orgs.id, o.id));
  await reload();
});

describe("Excel import", () => {
  it("reads CSV with quotes, semicolons and Indian dates", () => {
    expect(parseCsv('Name,Mobile\n"Shah, Ravi",98765 43210\n')).toEqual([["Name", "Mobile"], ["Shah, Ravi", "98765 43210"]]);
    expect(parseCsv("Name;Mobile\r\nA;1\r\n")).toEqual([["Name", "Mobile"], ["A", "1"]]);
    expect(parseDate("17-12-2026")).toBe("2026-12-17");
    expect(parseDate("5/1/26")).toBe("2026-01-05");
    expect(parseDate("17 Dec 2026")).toBe("2026-12-17");
    expect(parseDate("2026-02-30")).toBeNull();
    expect(parseDate("46000")).toBe("2025-12-09");
  });

  it("previews, flags bad rows, then imports members with plans and opening dues", async () => {
    const end = addDays(T, 20);
    const dmy = (d: string) => d.split("-").reverse().join("-");
    const csv = [
      "Member Name,Phone,Package,Expiry,Balance,Member ID",
      `Ravi Shah,+91 98000 11111,Monthly,${dmy(end)},"₹1,200",`,
      `Neha Rao,98000 22222,Quarterly,,,G-77`,
      `No Plan Guy,98000 33333,,,,`,
      `Bad Plan,98000 44444,Platinum,,,`,
      `Dup,98000 22222,,,,`,
      `X,123,,,,`,
    ].join("\n");
    const p = await previewImport(G, csv);
    expect(p.good).toBe(3);
    expect(p.rows.find((r) => r.name === "Bad Plan")?.error).toContain("No plan called");
    expect(p.rows.find((r) => r.name === "Dup")?.error).toContain("twice");
    expect(p.rows.find((r) => r.name === "X")?.error).toBeTruthy();
    const ravi = p.rows.find((r) => r.name === "Ravi Shah")!;
    expect(ravi.phone).toBe("9800011111");
    expect(ravi.end).toBe(end);
    expect(ravi.start).toBe(addDays(end, -29));

    const r = await commitImport(G, csv);
    expect(r).toEqual({ imported: 3, skipped: 3 });
    const [m] = await db.select().from(schema.members).where(eq(schema.members.phone, "9800011111"));
    expect(await memberDue(db, G, m.id)).toBe(120000);
    const neha = (await db.select().from(schema.members).where(eq(schema.members.phone, "9800022222")))[0];
    expect(neha.code).toBe("G-77");
    // Opening balances are not GST invoices, and imported plans create no invoice.
    const reg = await gstRegister(G, addDays(T, -1), addDays(T, 1));
    expect(reg).toHaveLength(0);
    // A second run finds them all already there.
    expect((await previewImport(G, csv)).good).toBe(0);
  });
});

describe("member app and UPI", () => {
  let token: string, memberId: string, monthly: string;
  beforeAll(async () => {
    monthly = (await listPlans(G)).find((p) => p.name === "Monthly")!.id;
    const { member } = await createMember(G, { name: "App User", phone: "98111 00001", planId: monthly, paidPaise: 50000, mode: "cash" });
    memberId = member.id; token = member.portalToken;
  });

  it("builds a UPI link with the amount", () => {
    expect(upiLink({ upiId: "gym@upi", name: "My Gym" }, 150050, "M1001 dues")).toBe("upi://pay?pa=gym%40upi&pn=My%20Gym&am=1500.50&cu=INR&tn=M1001%20dues");
    expect(upiLink({ upiId: null, name: "x" }, 100, "x")).toBeNull();
  });

  it("shows the member their card, dues and plans, and nothing for a wrong token", async () => {
    const h = await portalHome(token);
    expect(h?.m.name).toBe("App User");
    expect(h?.profile.due).toBe(100000);
    expect(await portalHome("0".repeat(32))).toBeNull();
    expect(await portalHome("not-a-token")).toBeNull();
  });

  it("takes a UPI claim for dues, and the desk confirms it into a real payment", async () => {
    await expect(portalClaim(token, { amountPaise: 999999, utr: "123456789012" })).rejects.toThrow("more than you owe");
    await expect(portalClaim(token, { amountPaise: 100000, utr: "12" })).rejects.toThrow("UTR");
    await portalClaim(token, { amountPaise: 100000, utr: "123456789012" });
    await expect(portalClaim(token, { amountPaise: 100000, utr: "123456789012" })).rejects.toThrow("already sent");
    const [c] = await pendingClaims(G);
    await decideClaim(G, c.id, true);
    expect(await memberDue(db, G, memberId)).toBe(0);
    await expect(decideClaim(G, c.id, true)).rejects.toThrow("already handled");
  });

  it("renews from the app when the full plan price is paid", async () => {
    await expect(portalClaim(token, { amountPaise: 100, utr: "223456789012", planId: monthly })).rejects.toThrow("full plan price");
    await portalClaim(token, { amountPaise: 150000, utr: "223456789012", planId: monthly });
    const c = (await pendingClaims(G)).find((x) => x.utr === "223456789012")!;
    await decideClaim(G, c.id, true);
    const ms = await db.select().from(schema.memberships).where(eq(schema.memberships.memberId, memberId));
    expect(ms).toHaveLength(2);
    expect(await memberDue(db, G, memberId)).toBe(0);
  });

  it("books a class from the app", async () => {
    const wd = new Date(T + "T00:00:00Z").getUTCDay();
    const cls = await createClass(G, { name: "Yoga", weekdays: [wd], startTime: "23:30", durationMin: 30, capacity: 1 });
    expect(await portalBook(token, cls.id, T)).toBe("booked");
    await expect(portalBook(token, cls.id, addDays(T, 14))).rejects.toThrow("a week ahead");
  });

  it("checks in from the door QR only for a member of that gym", async () => {
    const door = G.org.doorToken;
    expect((await doorCheckin(door, undefined)).kind).toBe("unknown");
    expect((await doorCheckin("f".repeat(32), token)).kind).toBe("bad_door");
    const r = await doorCheckin(door, token);
    expect(r.kind === "result" && r.result.kind).toBe("ok");
    const other = await createGym({ gymName: "Other", ownerName: "O", email: "o2@feat.dev", passwordHash: "x" });
    const od = (await db.select().from(schema.orgs).where(eq(schema.orgs.id, other.org.id)))[0].doorToken;
    expect((await doorCheckin(od, token)).kind).toBe("unknown");
  });

  it("records measurements and refuses silly ones", async () => {
    await addMeasurement(G, memberId, { weightKg: 82.4, waist: 91 });
    await expect(addMeasurement(G, memberId, { weightKg: 900 })).rejects.toThrow("Weight");
    await expect(addMeasurement(G, memberId, {})).rejects.toThrow("at least one");
    const [x] = await listMeasurements(G, memberId);
    expect(x.weightG).toBe(82400);
    expect(x.waistMm).toBe(910);
    expect((await listTemplates(G)).length).toBeGreaterThanOrEqual(5);
  });
});

describe("expenses and profit", () => {
  it("subtracts expenses from collections by month", async () => {
    await addExpense(G, { day: T, category: "Rent", amountPaise: 2000000, mode: "bank_transfer" });
    await expect(addExpense(G, { day: addDays(T, 2), category: "Rent", amountPaise: 1, mode: "cash" })).rejects.toThrow("future");
    await expect(addExpense(G, { day: T, category: "Party", amountPaise: 1, mode: "cash" })).rejects.toThrow("category");
    const pl = await profitByMonth(G, 3);
    const cur = pl.months[2];
    expect(cur.expenses).toBe(2000000);
    expect(cur.profit).toBe(cur.income - 2000000);
    expect(pl.byCategory[0]).toEqual({ label: "Rent", v: 2000000 });
  });
});

describe("Free plan", () => {
  it("keeps a small gym running after its trial", async () => {
    const g = await createGym({ gymName: "Tiny Gym", ownerName: "T", email: "t@feat.dev", passwordHash: "x" });
    await db.update(schema.orgs).set({ trialEndsOn: addDays(T, -1) }).where(eq(schema.orgs.id, g.org.id));
    let o = (await db.select().from(schema.orgs).where(eq(schema.orgs.id, g.org.id)))[0];
    expect(gymStatus(o, T, 7)).toBe("trial_ended");
    await chooseFreePlan(g.org.id);
    o = (await db.select().from(schema.orgs).where(eq(schema.orgs.id, g.org.id)))[0];
    expect(gymStatus(o, T, 7)).toBe("active");
    expect(financialYear(T)).toBeTruthy();
  });
});
