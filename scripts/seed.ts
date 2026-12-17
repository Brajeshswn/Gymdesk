// Fills the database with a sample gym for demos: `npm run db:seed`.
// Log in as owner@demo.gym / demo1234 (also manager@, desk@ and trainer@ demo.gym, same password).
import { eq, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { db, schema } from "../src/db";
import { addDays, today, weekday, TZ } from "../src/lib/dates";
import { createGym, addStaff, listPlans } from "../src/lib/services/gym";
import { ensureSaasPlans, getPlatform, startTrial } from "../src/lib/services/platform";
import { gstSplit } from "../src/lib/money";
import { financialYear } from "../src/lib/dates";
import { sellPlan, type SCtx } from "../src/lib/services/core";
import { runGymAutomation } from "../src/lib/services/automation";

let seed = 20261216;
const r = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
const ri = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
const phone = () => `555${ri(10, 99)} ${ri(10000, 99999)}`;

const fM = ["Aarav", "Vivaan", "Aditya", "Rahul", "Karan", "Siddharth", "Nikhil", "Rohan", "Manish", "Deepak", "Harsh", "Yash", "Kunal", "Amit", "Sahil", "Varun", "Ankit", "Gaurav", "Mohit", "Ishaan", "Faizan", "Gurpreet", "Abhishek", "Tarun"];
const fF = ["Ananya", "Priya", "Diya", "Neha", "Riya", "Shruti", "Megha", "Pooja", "Aditi", "Simran", "Kriti", "Tanvi", "Nisha", "Sana", "Ishita", "Divya", "Shreya", "Aisha"];
const ln = ["Sharma", "Verma", "Gupta", "Patel", "Singh", "Reddy", "Nair", "Joshi", "Mehta", "Kapoor", "Chopra", "Desai", "Kulkarni", "Bose", "Das", "Pillai", "Agarwal", "Khan", "Yadav", "Saxena", "Bhatia", "Rao", "Mishra", "Shetty"];

async function main() {
  const exists = await db.select().from(schema.users).where(eq(schema.users.email, "owner@demo.gym"));
  await ensureSaasPlans();
  if (exists.length) { console.log("Demo gym already exists. Log in as owner@demo.gym / demo1234"); process.exit(0); }
  const hash = await bcrypt.hash("demo1234", 10);
  const { org, owner } = await createGym({ gymName: "Iron Valley Fitness", ownerName: "Rohit Malhotra", email: "owner@demo.gym", passwordHash: hash });
  await db.update(schema.orgs).set({ gstin: "27ABCDE1234F1Z5", stateCode: "27", address: "Shop 4, Sample Complex, Link Road", upiId: "ironvalley@upi" }).where(eq(schema.orgs.id, org.id));
  const [o] = await db.select().from(schema.orgs).where(eq(schema.orgs.id, org.id));
  const ctx: SCtx = { orgId: org.id, userId: owner.id, role: "owner", org: o };
  await addStaff(ctx, { name: "Sneha Iyer", email: "manager@demo.gym", role: "manager", passwordHash: hash });
  await addStaff(ctx, { name: "Pooja Nair", email: "desk@demo.gym", role: "front_desk", passwordHash: hash });
  await addStaff(ctx, { name: "Imran Qureshi", email: "desk2@demo.gym", role: "front_desk", passwordHash: hash });
  const t1 = await addStaff(ctx, { name: "Arjun Rathore", email: "trainer@demo.gym", role: "trainer", speciality: "Strength, spin", passwordHash: hash });
  const t2 = await addStaff(ctx, { name: "Kavya Menon", email: "kavya@demo.gym", role: "trainer", speciality: "Yoga, Zumba", passwordHash: hash });
  const t3 = await addStaff(ctx, { name: "Vikram Sandhu", email: "vikram@demo.gym", role: "trainer", speciality: "CrossFit, HIIT", passwordHash: hash });
  const plans = await listPlans(ctx);
  const P = (n: string) => plans.find((p) => p.name.startsWith(n))!;
  const weights = ["Monthly", "Monthly", "Monthly", "Monthly", "Quarterly", "Quarterly", "Quarterly", "Half", "Half", "Annual", "Annual", "Personal"];
  const T = today();

  // Plan each member's purchase history first, then sell in date order so invoice numbers run in order.
  type Sale = { day: string; memberIdx: number; planId: string; paid: number; mode: "upi" | "cash" | "card" | "bank_transfer" };
  const sales: Sale[] = [];
  const people: { name: string; phone: string; trainerId: string | null; goal: string; joined: string }[] = [];
  for (let i = 0; i < 150; i++) {
    const female = r() < 0.42;
    const plan = P(pick(weights));
    const end = r() < 0.2 ? addDays(T, -ri(1, 90)) : addDays(T, ri(0, Math.min(plan.durationDays - 1, 320)));
    const start = addDays(end, -(plan.durationDays - 1));
    const history: string[] = [start];
    let s = start;
    while (r() < 0.75) { s = addDays(s, -plan.durationDays); if (s < addDays(T, -200)) break; history.unshift(s); }
    people.push({ name: `${pick(female ? fF : fM)} ${pick(ln)}`, phone: phone(), trainerId: plan.kind === "pt" ? pick([t1.id, t2.id, t3.id]) : null, goal: pick(["Weight loss", "Muscle gain", "General fitness", "Strength", "Flexibility"]), joined: history[0] });
    history.forEach((d, k) => {
      const last = k === history.length - 1;
      const due = last && r() < 0.13 ? ri(5, 25) * 10000 : 0;
      sales.push({ day: d, memberIdx: i, planId: plan.id, paid: plan.pricePaise - due, mode: pick(["upi", "upi", "upi", "upi", "cash", "cash", "card", "bank_transfer"]) });
    });
  }
  sales.sort((a, b) => a.day.localeCompare(b.day));
  const memberIds: string[] = [];
  for (const [i, p] of people.entries()) {
    const [m] = await db.insert(schema.members).values({ orgId: org.id, code: "M" + (1001 + i), name: p.name, phone: p.phone, goal: p.goal, trainerId: p.trainerId, joinedOn: p.joined }).returning();
    memberIds.push(m.id);
  }
  for (const s of sales) {
    await db.transaction(async (tx) => {
      const { invoice } = await sellPlan(tx, ctx, { memberId: memberIds[s.memberIdx], planId: s.planId, startDate: s.day, paidPaise: s.paid, mode: s.mode });
      await tx.update(schema.invoices).set({ issuedOn: s.day }).where(eq(schema.invoices.id, invoice.id));
      await tx.update(schema.payments).set({ paidOn: s.day }).where(eq(schema.payments.invoiceId, invoice.id));
    });
  }
  // A few frozen memberships.
  await db.execute(sql`update memberships set status = 'frozen', frozen_on = ${addDays(T, -6)} where id in (
    select id from memberships where org_id = ${org.id} and end_date > ${addDays(T, 40)} order by id limit 4)`);

  // Check-ins over the last 30 days, at realistic hours.
  const running = await db.execute<{ member_id: string; start_date: string; end_date: string }>(sql`
    select ms.member_id, ms.start_date::text, ms.end_date::text from memberships ms join members m on m.id = ms.member_id
    where ms.org_id = ${org.id} and ms.status = 'active' and ms.end_date >= ${addDays(T, -30)}`);
  const nowH = Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hour12: false }).format(new Date()));
  const rows: (typeof schema.checkins.$inferInsert)[] = [];
  // About one in ten members has stopped coming, so the "paid up but not coming" report has something to show.
  const regular = new Map(running.map((m) => [m.member_id, r() < 0.9 ? 0.42 : 0]));
  for (let d = 0; d < 30; d++) {
    const day = addDays(T, -d);
    for (const m of running) {
      const p = d > 16 ? 0.42 : regular.get(m.member_id)!;
      if (m.start_date > day || m.end_date < day || r() > p) continue;
      const h = r() < 0.56 ? 5.5 + r() * 4.5 : 16 + r() * 5.5;
      if (d === 0 && h > nowH) continue;
      const hh = String(Math.floor(h)).padStart(2, "0"), mm = String(Math.floor((h % 1) * 60)).padStart(2, "0");
      rows.push({ orgId: org.id, memberId: m.member_id, day, at: new Date(`${day}T${hh}:${mm}:00+05:30`) });
    }
  }
  for (let i = 0; i < rows.length; i += 500) await db.insert(schema.checkins).values(rows.slice(i, i + 500)).onConflictDoNothing();

  // Weekly classes and bookings for the coming week.
  const cl = [["Power Yoga", t2.id, [1, 2, 4, 6], "06:30", 60, 18], ["HIIT Blast", t3.id, [1, 3, 5], "07:00", 45, 20], ["Spin", t1.id, [0, 6], "08:00", 45, 15], ["Strength fundamentals", t1.id, [2, 4], "18:00", 60, 12], ["CrossFit WOD", t3.id, [1, 2, 3, 4, 5, 6], "18:30", 60, 16], ["Zumba", t2.id, [1, 3, 5], "19:00", 45, 25]] as const;
  const active = await db.execute<{ member_id: string }>(sql`
    select ms.member_id from memberships ms join members m on m.id = ms.member_id where ms.org_id = ${org.id} and ms.status = 'active' and ms.end_date >= ${addDays(T, 7)} and ms.start_date <= ${T}`);
  for (const [name, trainerId, days, startTime, durationMin, capacity] of cl) {
    const [c] = await db.insert(schema.classes).values({ orgId: org.id, name, trainerId, weekdays: [...days], startTime, durationMin, capacity }).returning();
    const pool = active;
    for (let d = 0; d < 7; d++) {
      const day = addDays(T, d);
      if (!(days as readonly number[]).includes(weekday(day))) continue;
      const n = Math.min(pool.length, Math.round(capacity * (d < 2 ? 0.55 + r() * 0.45 : 0.15 + r() * 0.5)));
      const chosen = [...pool].sort(() => r() - 0.5).slice(0, n);
      if (chosen.length) await db.insert(schema.bookings).values(chosen.map((a) => ({ orgId: org.id, classId: c.id, memberId: a.member_id, day }))).onConflictDoNothing();
    }
  }

  const notes = ["Wants morning batch", "Asked about couple discount", "Comparing with a nearby gym", "Interested in PT for weight loss", "Student, asked for a discount", "Will visit with a friend", "Wants a free trial first"];
  for (let i = 0; i < 28; i++) {
    const female = r() < 0.45;
    await db.insert(schema.leads).values({
      orgId: org.id, name: `${pick(female ? fF : fM)} ${pick(ln)}`, phone: phone(),
      source: pick(["Walk-in", "Instagram", "Google", "Referral", "Listing site", "Website", "Phone call"]), interestPlanId: P(pick(weights)).id,
      stage: pick(["new", "new", "contacted", "contacted", "contacted", "trial", "trial", "won", "lost"] as const),
      followUpOn: addDays(T, ri(-4, 6)), notes: pick(notes), createdAt: new Date(Date.now() - ri(0, 40) * 86400000),
    });
  }
  // Expenses for the profit report: the usual monthly bills plus a few one-offs.
  for (let mo = 5; mo >= 0; mo--) {
    const d0 = new Date(Date.UTC(+T.slice(0, 4), +T.slice(5, 7) - 1 - mo, 1)).toISOString().slice(0, 10);
    const inMonth = (day: number) => { const d = addDays(d0, day - 1); return d > T ? T : d; };
    const ex: [string, number, number, string][] = [
      ["Rent", 1, 40000, "Monthly rent"], ["Salaries", 1, 62000, "Trainers and desk"], ["Electricity", 10, ri(9000, 14000), "MSEB bill"],
      ["Internet and phone", 12, 1499, "Broadband"], ["Cleaning", 15, 6000, "Housekeeping contract"],
      ...(r() < 0.6 ? [["Maintenance", ri(5, 25), ri(2500, 9000), pick(["Treadmill belt", "AC service", "Cable replacement", "Plumbing"])] as [string, number, number, string]] : []),
      ...(r() < 0.5 ? [["Marketing", ri(3, 20), ri(3000, 12000), pick(["Instagram ads", "Pamphlets", "Google ads"])] as [string, number, number, string]] : []),
      ...(mo === 3 ? [["Equipment", 8, 45000, "New dumbbell rack and plates"] as [string, number, number, string]] : []),
    ];
    for (const [category, day, rs, note] of ex) {
      if (inMonth(day) > T) continue;
      await db.insert(schema.expenses).values({ orgId: org.id, day: inMonth(day), category, amountPaise: rs * 100, mode: rs > 20000 ? "bank_transfer" : pick(["cash", "upi"] as const), note, byUser: owner.id });
    }
  }
  // Workout and diet plans and monthly measurements for members with a trainer.
  const tpls = await db.select().from(schema.planTemplates).where(eq(schema.planTemplates.orgId, org.id));
  const trained = await db.execute<{ id: string; joined_on: string; trainer_id: string | null }>(sql`
    select id, joined_on::text, trainer_id from members where org_id = ${org.id} order by trainer_id nulls last, joined_on limit 40`);
  for (const mm of trained) {
    const w = tpls.filter((x) => x.kind === "workout"), dt = tpls.filter((x) => x.kind === "diet");
    await db.update(schema.members).set({ workoutPlan: pick(w).body, dietPlan: pick(dt).body }).where(eq(schema.members.id, mm.id));
    let kg = ri(62, 96) + r();
    const fat = ri(18, 32);
    for (let k = 0; k < 6; k++) {
      const day = addDays(T, -150 + k * 30 + ri(-3, 3));
      if (day < mm.joined_on) continue;
      kg -= 0.4 + r() * 1.2;
      await db.insert(schema.measurements).values({
        orgId: org.id, memberId: mm.id, day: day > T ? T : day, weightG: Math.round(kg * 1000), bodyFatX10: Math.round((fat - k * 0.6) * 10),
        waistMm: Math.round((kg * 1.05 + 10) * 10), chestMm: Math.round((kg * 0.9 + 30) * 10), armsMm: Math.round((kg * 0.25 + 12) * 10), byUser: mm.trainer_id ?? t1.id,
      });
    }
  }
  // Two members paid from the app; the desk still has to confirm.
  const owing = await db.execute<{ member_id: string; due: string }>(sql`
    select i.member_id, sum(i.total_paise) - coalesce((select sum(amount_paise) from payments y where y.member_id = i.member_id),0) as due
    from invoices i where i.org_id = ${org.id} group by i.member_id having sum(i.total_paise) - coalesce((select sum(amount_paise) from payments y where y.member_id = i.member_id),0) > 0 limit 2`);
  for (const [i, w] of owing.entries()) {
    await db.insert(schema.payClaims).values({ orgId: org.id, memberId: w.member_id, amountPaise: Number(w.due), utr: String(434500000000 + ri(100000, 999999) + i), createdAt: new Date(Date.now() - ri(1, 5) * 3600_000) });
  }
  // WhatsApp autopilot history: the last three mornings went out, today's is waiting at the desk.
  await db.update(schema.orgs).set({ reportPhone: "55500 12345" }).where(eq(schema.orgs.id, org.id));
  const [o2] = await db.select().from(schema.orgs).where(eq(schema.orgs.id, org.id));
  for (const back of [3, 2, 1]) {
    const day = addDays(T, -back);
    await runGymAutomation(o2, day);
    await db.update(schema.messages).set({ status: "sent", channel: "api", sentAt: sql`(${day}::date + time '09:02') at time zone ${TZ}` }).where(eq(schema.messages.forDay, day));
  }
  await runGymAutomation(o2, T);
  await seedPlatform(org.id, hash);
  console.log(`Seeded ${people.length} members, ${sales.length} invoices, ${rows.length} check-ins.`);
  console.log("Log in as owner@demo.gym / demo1234. Super Admin: admin@demo.gym / admin-demo-1234 at /admin");
  process.exit(0);
}

/** The platform side: a Super Admin, more gyms on trials and plans, and subscription invoices. */
async function seedPlatform(ironValleyId: string, hash: string) {
  const T = today();
  await db.insert(schema.platformAdmins).values({ name: "Platform owner", email: "admin@demo.gym", passwordHash: await bcrypt.hash("admin-demo-1234", 10) }).onConflictDoNothing();
  await getPlatform();
  await db.update(schema.platformSettings).set({ name: "Gym Desk", gstin: "27PQRSX5678K1Z2", stateCode: "27", address: "Sample Tech Park, Pune", supportPhone: "+91 55500 00000", supportEmail: "support@gymdesk.example" });
  const plans = await ensureSaasPlans();
  const [admin] = await db.select().from(schema.platformAdmins).limit(1);
  const P = (n: string) => plans.find((p) => p.name === n)!;
  const gyms: { name: string; city: string; owner: string; plan: string; cycle: "monthly" | "annual"; status: "active" | "trial" | "past_due" | "trial_ended" | "suspended"; age: number; members: number }[] = [
    { name: "Iron Valley Fitness", city: "Mumbai", owner: "", plan: "Growth", cycle: "annual", status: "active", age: 290, members: 0 },
    { name: "Pulse Fitness Studio", city: "Pune", owner: "Rakesh Jain", plan: "Growth", cycle: "monthly", status: "active", age: 240, members: 210 },
    { name: "Core Strength Gym", city: "Indore", owner: "Meera Kulkarni", plan: "Starter", cycle: "monthly", status: "active", age: 180, members: 96 },
    { name: "Titan Health Club", city: "Jaipur", owner: "Ajay Thakur", plan: "Pro", cycle: "annual", status: "active", age: 330, members: 640 },
    { name: "Zen Yoga and Fitness", city: "Kochi", owner: "Rekha Pillai", plan: "Starter", cycle: "monthly", status: "active", age: 120, members: 138 },
    { name: "Beast Mode Gym", city: "Lucknow", owner: "Farhan Shaikh", plan: "Growth", cycle: "monthly", status: "past_due", age: 150, members: 260 },
    { name: "Urban Fitness Centre", city: "Nagpur", owner: "Neelam Saini", plan: "Growth", cycle: "monthly", status: "active", age: 95, members: 330 },
    { name: "Sparta CrossFit", city: "Chandigarh", owner: "Harpreet Gill", plan: "Pro", cycle: "monthly", status: "active", age: 200, members: 410 },
    { name: "Vital Gym and Spa", city: "Surat", owner: "Sonal Shah", plan: "Starter", cycle: "monthly", status: "suspended", age: 160, members: 70 },
    { name: "Peak Performance", city: "Bhopal", owner: "Manoj Tiwari", plan: "Growth", cycle: "monthly", status: "trial", age: 9, members: 45 },
    { name: "Flex Fitness", city: "Mysuru", owner: "Kiran Rao", plan: "Growth", cycle: "monthly", status: "trial", age: 4, members: 18 },
    { name: "Muscle Hub", city: "Dehradun", owner: "Sandeep Negi", plan: "Growth", cycle: "monthly", status: "trial_ended", age: 20, members: 30 },
    { name: "Energy Fitness", city: "Vadodara", owner: "Tina Dsouza", plan: "Starter", cycle: "monthly", status: "active", age: 60, members: 85 },
  ];
  let invNo = 0;
  for (const g of gyms) {
    let orgId = ironValleyId;
    if (g.name !== "Iron Valley Fitness") {
      const email = g.name.toLowerCase().replace(/[^a-z]+/g, "") + "@demo.gym";
      const { org } = await createGym({ gymName: g.name, ownerName: g.owner, email, passwordHash: hash, phone: phone() });
      orgId = org.id;
      // Members with running memberships, so the Super Admin sees real usage counts.
      const [plan] = await listPlans({ orgId, userId: null, role: "owner", org });
      const ms = Array.from({ length: g.members }, (_, i) => ({ orgId, code: "M" + (1001 + i), name: `${pick(r() < 0.45 ? fF : fM)} ${pick(ln)}`, phone: phone() + i, joinedOn: addDays(T, -ri(1, g.age)) }));
      for (let i = 0; i < ms.length; i += 500) {
        const ins = await db.insert(schema.members).values(ms.slice(i, i + 500)).returning({ id: schema.members.id });
        await db.insert(schema.memberships).values(ins.map((m) => ({ orgId, memberId: m.id, planId: plan.id, startDate: addDays(T, -ri(0, 25)), endDate: addDays(T, ri(5, 60)), pricePaise: plan.pricePaise })));
        const ck = ins.flatMap((m) => Array.from({ length: 30 }, (_, d) => addDays(T, -d)).filter(() => r() < (g.status === "suspended" ? 0 : 0.35)).map((day) => ({ orgId, memberId: m.id, day })));
        for (let k = 0; k < ck.length; k += 2000) await db.insert(schema.checkins).values(ck.slice(k, k + 2000)).onConflictDoNothing();
      }
    }
    const created = new Date(Date.now() - g.age * 86400000);
    await db.update(schema.orgs).set({ city: g.city, createdAt: created }).where(eq(schema.orgs.id, orgId));
    await startTrial(orgId, { planId: P(g.plan).id, city: g.city });
    const joined = addDays(T, -g.age);
    if (g.status === "trial") { await db.update(schema.orgs).set({ trialEndsOn: addDays(joined, 14) }).where(eq(schema.orgs.id, orgId)); continue; }
    if (g.status === "trial_ended") { await db.update(schema.orgs).set({ trialEndsOn: addDays(joined, 14) }).where(eq(schema.orgs.id, orgId)); continue; }
    // Paying gyms: invoices every period since the trial ended.
    const plan = P(g.plan), annual = g.cycle === "annual", step = annual ? 365 : 30, price = annual ? plan.yearPaise ?? plan.monthPaise * 10 : plan.monthPaise;
    const stopBefore = g.status === "past_due" ? addDays(T, -40) : g.status === "suspended" ? addDays(T, -75) : T;
    let d = addDays(joined, 14), paidUntil = d;
    while (d <= stopBefore) {
      const end = addDays(d, step - 1);
      const s = gstSplit(price, 18, { inclusive: true, interState: false });
      invNo++;
      await db.insert(schema.saasInvoices).values({ orgId, planId: plan.id, number: `GD/${financialYear(d)}/${String(invNo).padStart(5, "0")}`, issuedOn: d, periodStart: d, periodEnd: end,
        description: `Gym Desk ${plan.name} plan, ${annual ? "annual" : "monthly"}`, taxablePaise: s.taxable, cgstPaise: s.cgst, sgstPaise: s.sgst, totalPaise: s.total, mode: pick(["UPI", "UPI", "Bank transfer", "Card"]), recordedBy: admin.id });
      paidUntil = end; d = addDays(end, 1);
    }
    if (g.status === "past_due") paidUntil = addDays(T, -3);
    await db.update(schema.orgs).set({ billingCycle: g.cycle, paidUntil, suspended: g.status === "suspended", suspendedReason: g.status === "suspended" ? "Unpaid for two months" : null }).where(eq(schema.orgs.id, orgId));
  }
  await db.insert(schema.saasCounters).values({ fy: financialYear(T), last: invNo }).onConflictDoUpdate({ target: schema.saasCounters.fy, set: { last: invNo } });
}

main().catch((e) => { console.error(e); process.exit(1); });
