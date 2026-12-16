import { and, asc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { addDays, today, weekday } from "@/lib/dates";
import { audit, currentMembership, UserError, type SCtx } from "./core";

export type ClassSlot = {
  id: string; name: string; trainer: string | null; branch: string; startTime: string; durationMin: number;
  capacity: number; booked: number; waitlist: number;
};

/** The next `days` days of classes with how many are booked. */
export async function schedule(ctx: SCtx, days = 7) {
  const t = today();
  const cls = await db.execute<{ id: string; name: string; trainer: string | null; branch: string; weekdays: number[]; start_time: string; duration_min: number; capacity: number }>(sql`
    select c.id, c.name, u.name as trainer, b.name as branch, c.weekdays, to_char(c.start_time,'HH24:MI') as start_time, c.duration_min, c.capacity
    from classes c join branches b on b.id = c.branch_id left join users u on u.id = c.trainer_id
    where c.org_id = ${ctx.orgId} and c.active ${ctx.branchId ? sql`and c.branch_id = ${ctx.branchId}` : sql``}
    order by c.start_time`);
  const counts = await db.execute<{ class_id: string; day: string; booked: string; waitlist: string }>(sql`
    select class_id, day::text, count(*) filter (where status in ('booked','attended')) as booked, count(*) filter (where status = 'waitlist') as waitlist
    from bookings where org_id = ${ctx.orgId} and day between ${t} and ${addDays(t, days - 1)} group by class_id, day`);
  const key = (c: string, d: string) => c + "|" + d;
  const cm = new Map(counts.map((c) => [key(c.class_id, c.day), c]));
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(t, i);
    const wd = weekday(day);
    const slots: ClassSlot[] = cls.filter((c) => c.weekdays.includes(wd)).map((c) => {
      const n = cm.get(key(c.id, day));
      return { id: c.id, name: c.name, trainer: c.trainer, branch: c.branch, startTime: c.start_time, durationMin: c.duration_min, capacity: c.capacity, booked: Number(n?.booked ?? 0), waitlist: Number(n?.waitlist ?? 0) };
    });
    return { day, slots };
  });
}

export async function createClass(ctx: SCtx, c: { name: string; branchId: string; trainerId?: string | null; weekdays: number[]; startTime: string; durationMin: number; capacity: number }) {
  if (!c.weekdays.length) throw new UserError("Pick at least one day.");
  const [b] = await db.select().from(schema.branches).where(and(eq(schema.branches.id, c.branchId), eq(schema.branches.orgId, ctx.orgId)));
  if (!b) throw new UserError("Pick a branch.");
  const [row] = await db.insert(schema.classes).values({ orgId: ctx.orgId, ...c, trainerId: c.trainerId || null }).returning();
  await audit(db, ctx, "class.created", "class", row.id);
  return row;
}

export async function archiveClass(ctx: SCtx, id: string) {
  await db.update(schema.classes).set({ active: false }).where(and(eq(schema.classes.id, id), eq(schema.classes.orgId, ctx.orgId)));
}

export async function classDay(ctx: SCtx, classId: string, day: string) {
  const [c] = await db.select().from(schema.classes).where(and(eq(schema.classes.id, classId), eq(schema.classes.orgId, ctx.orgId)));
  if (!c) return null;
  const list = await db.execute<{ id: string; member_id: string; name: string; code: string; status: string }>(sql`
    select bk.id, bk.member_id, m.name, m.code, bk.status from bookings bk join members m on m.id = bk.member_id
    where bk.class_id = ${classId} and bk.day = ${day} and bk.status <> 'cancelled' order by bk.status, bk.created_at`);
  return { cls: c, list };
}

/** Book a member; full classes put them on the waitlist. */
export async function book(ctx: SCtx, classId: string, memberId: string, day: string) {
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(schema.classes).where(and(eq(schema.classes.id, classId), eq(schema.classes.orgId, ctx.orgId))).for("update");
    if (!c) throw new UserError("Class not found.");
    if (!c.weekdays.includes(weekday(day))) throw new UserError("This class doesn't run on that day.");
    if (day < today()) throw new UserError("That class is in the past.");
    const ms = await currentMembership(tx, ctx, memberId);
    if (!ms || ms.status !== "active" || ms.endDate < day) throw new UserError("This member has no running membership on that day.");
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(schema.bookings)
      .where(and(eq(schema.bookings.classId, classId), eq(schema.bookings.day, day), sql`${schema.bookings.status} in ('booked','attended')`));
    const status = n >= c.capacity ? "waitlist" : "booked";
    await tx.insert(schema.bookings).values({ orgId: ctx.orgId, classId, memberId, day, status })
      .onConflictDoUpdate({ target: [schema.bookings.classId, schema.bookings.memberId, schema.bookings.day], set: { status, createdAt: new Date() } });
    return status;
  });
}

/** Cancel a booking; the first person on the waitlist moves up. */
export async function cancelBooking(ctx: SCtx, bookingId: string) {
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(schema.bookings).where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.orgId, ctx.orgId)));
    if (!b) throw new UserError("Booking not found.");
    await tx.update(schema.bookings).set({ status: "cancelled" }).where(eq(schema.bookings.id, b.id));
    if (b.status === "booked") {
      const [next] = await tx.select().from(schema.bookings)
        .where(and(eq(schema.bookings.classId, b.classId), eq(schema.bookings.day, b.day), eq(schema.bookings.status, "waitlist")))
        .orderBy(asc(schema.bookings.createdAt)).limit(1);
      if (next) await tx.update(schema.bookings).set({ status: "booked" }).where(eq(schema.bookings.id, next.id));
    }
  });
}
