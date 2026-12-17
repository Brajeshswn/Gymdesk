import { and, desc, eq, sql } from "drizzle-orm";
import QRCode from "qrcode";
import { db, schema } from "@/db";
import { addDays, today } from "@/lib/dates";
import { canUseApp, gymStatus } from "@/lib/subscription";
import { audit, collectDue, getPlanRow, memberDue, sellPlan, UserError, type SCtx } from "./core";
import { book, cancelBooking, schedule } from "./classes";
import { checkIn } from "./checkin";
import { getPlatform } from "./platform";
import { memberProfile } from "./members";

/*
 * The member app. Each member has a private link (/m/<token>) the gym shares on WhatsApp: no password
 * to forget, like the Indian apps members already use. Opening it also remembers the member on that
 * phone, so scanning the QR on the gym door checks them in.
 */

/** upi:// link that opens GPay, PhonePe, Paytm or BHIM with the amount filled in. */
export function upiLink(o: { upiId: string | null; name: string }, amountPaise: number, note: string) {
  if (!o.upiId) return null;
  const q = new URLSearchParams({ pa: o.upiId, pn: o.name.slice(0, 40), am: (amountPaise / 100).toFixed(2), cu: "INR", tn: note.slice(0, 60) });
  return "upi://pay?" + q.toString().replace(/\+/g, "%20");
}

export const qrSvg = (text: string, size = 220) => QRCode.toString(text, { type: "svg", margin: 1, width: size, errorCorrectionLevel: "M" });

/** A service context for things the member does themselves. */
async function memberCtx(token: string) {
  if (!/^[a-f0-9]{32}$/.test(token)) return null;
  const [m] = await db.select().from(schema.members).where(eq(schema.members.portalToken, token));
  if (!m) return null;
  const [org] = await db.select().from(schema.orgs).where(eq(schema.orgs.id, m.orgId));
  const platform = await getPlatform();
  if (!canUseApp(gymStatus(org, today(), platform.graceDays))) return null;
  const ctx: SCtx = { orgId: org.id, userId: null, role: "front_desk", org };
  return { m, org, ctx };
}

export async function portalHome(token: string) {
  const mc = await memberCtx(token);
  if (!mc) return null;
  const { m, org, ctx } = mc;
  const [profile, week, plans, claims, bookings, meas] = await Promise.all([
    memberProfile(ctx, m.id),
    schedule(ctx, 7),
    db.select().from(schema.plans).where(and(eq(schema.plans.orgId, org.id), eq(schema.plans.active, true))).orderBy(schema.plans.durationDays),
    db.select().from(schema.payClaims).where(and(eq(schema.payClaims.memberId, m.id), eq(schema.payClaims.status, "pending"))),
    db.execute<{ id: string; class_id: string; day: string; status: string }>(sql`
      select id, class_id, day::text, status from bookings where member_id = ${m.id} and day >= ${today()} and status in ('booked','waitlist')`),
    db.select().from(schema.measurements).where(eq(schema.measurements.memberId, m.id)).orderBy(desc(schema.measurements.day)).limit(12),
  ]);
  return { m, org, profile: profile!, week, plans, claims, bookings, measurements: meas.reverse() };
}

export async function portalBook(token: string, classId: string, day: string) {
  const mc = await memberCtx(token);
  if (!mc) throw new UserError("This link no longer works. Ask your gym for a new one.");
  if (day > addDays(today(), 6)) throw new UserError("You can book up to a week ahead.");
  return book(mc.ctx, classId, mc.m.id, day);
}

export async function portalCancel(token: string, bookingId: string) {
  const mc = await memberCtx(token);
  if (!mc) throw new UserError("This link no longer works.");
  const [b] = await db.select().from(schema.bookings).where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.memberId, mc.m.id)));
  if (!b) throw new UserError("Booking not found.");
  await cancelBooking(mc.ctx, bookingId);
}

/** The member paid by UPI and sends the reference; it waits for the desk to confirm. */
export async function portalClaim(token: string, input: { amountPaise: number; utr: string; planId?: string | null }) {
  const mc = await memberCtx(token);
  if (!mc) throw new UserError("This link no longer works.");
  const utr = input.utr.replace(/\s/g, "");
  if (!/^[A-Za-z0-9]{8,22}$/.test(utr)) throw new UserError("Enter the UPI reference (UTR) from your payment app. It is usually 12 digits.");
  if (input.amountPaise <= 0) throw new UserError("Enter the amount you paid.");
  if (input.planId) {
    const p = await getPlanRow(db, mc.ctx, input.planId);
    if (input.amountPaise !== p.pricePaise) throw new UserError("Pay the full plan price to renew from the app, or renew at the desk.");
  } else if (input.amountPaise > (await memberDue(db, mc.ctx, mc.m.id))) throw new UserError("That is more than you owe.");
  const [row] = await db.insert(schema.payClaims).values({ orgId: mc.org.id, memberId: mc.m.id, amountPaise: input.amountPaise, utr, planId: input.planId || null })
    .onConflictDoNothing().returning();
  if (!row) throw new UserError("This UPI reference was already sent.");
  return row;
}

/** Door QR: the member's phone remembers them; scanning checks them in. */
export async function doorCheckin(doorToken: string, memberToken: string | undefined) {
  const [org] = await db.select().from(schema.orgs).where(eq(schema.orgs.doorToken, doorToken));
  if (!org) return { kind: "bad_door" as const };
  if (!memberToken) return { kind: "unknown" as const, gym: org.name };
  const mc = await memberCtx(memberToken);
  if (!mc || mc.org.id !== org.id) return { kind: "unknown" as const, gym: org.name };
  return { kind: "result" as const, gym: org.name, token: memberToken, result: await checkIn(mc.ctx, mc.m.code, "qr") };
}

// ---------- the desk side ----------

export async function pendingClaims(ctx: SCtx) {
  return db.execute<{ id: string; member_id: string; name: string; code: string; amount_paise: number; utr: string; plan: string | null; created_at: Date }>(sql`
    select c.id, c.member_id, m.name, m.code, c.amount_paise, c.utr, p.name as plan, c.created_at
    from pay_claims c join members m on m.id = c.member_id left join plans p on p.id = c.plan_id
    where c.org_id = ${ctx.orgId} and c.status = 'pending' order by c.created_at`);
}

export async function decideClaim(ctx: SCtx, id: string, confirm: boolean) {
  const [c] = await db.select().from(schema.payClaims).where(and(eq(schema.payClaims.id, id), eq(schema.payClaims.orgId, ctx.orgId)));
  if (!c || c.status !== "pending") throw new UserError("That payment was already handled.");
  if (confirm) {
    if (c.planId) {
      await db.transaction((tx) => sellPlan(tx, ctx, { memberId: c.memberId, planId: c.planId!, paidPaise: c.amountPaise, mode: "upi", reference: c.utr }));
    } else {
      await collectDue(ctx, c.memberId, Math.min(c.amountPaise, await memberDue(db, ctx, c.memberId)), "upi", c.utr);
    }
  }
  await db.update(schema.payClaims).set({ status: confirm ? "confirmed" : "rejected", decidedBy: ctx.userId, decidedAt: new Date() }).where(eq(schema.payClaims.id, id));
  await audit(db, ctx, confirm ? "upi.confirmed" : "upi.rejected", "member", c.memberId, { amount: c.amountPaise, utr: c.utr });
}

export async function newPortalLink(ctx: SCtx, memberId: string) {
  const [m] = await db.update(schema.members).set({ portalToken: sql`replace(gen_random_uuid()::text, '-', '')` })
    .where(and(eq(schema.members.id, memberId), eq(schema.members.orgId, ctx.orgId))).returning();
  if (!m) throw new UserError("Member not found.");
  await audit(db, ctx, "member.app_link_reset", "member", memberId);
  return m.portalToken;
}

export async function newDoorCode(ctx: SCtx) {
  await db.update(schema.orgs).set({ doorToken: sql`replace(gen_random_uuid()::text, '-', '')` }).where(eq(schema.orgs.id, ctx.orgId));
  await audit(db, ctx, "gym.door_code_reset", "org", ctx.orgId);
}
