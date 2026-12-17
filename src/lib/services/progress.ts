import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { today } from "@/lib/dates";
import { audit, getMemberRow, UserError, type SCtx } from "./core";

/* Trainers record body measurements and hand out workout and diet plans; members see both in their app. */

export type MeasureInput = { day?: string; weightKg?: number | null; bodyFat?: number | null; chest?: number | null; waist?: number | null; hips?: number | null; arms?: number | null; thighs?: number | null; notes?: string | null };

const x = (v: number | null | undefined, k: number, lo: number, hi: number, what: string) => {
  if (v == null || Number.isNaN(v)) return null;
  if (v < lo || v > hi) throw new UserError(`${what} should be between ${lo} and ${hi}.`);
  return Math.round(v * k);
};

export async function addMeasurement(ctx: SCtx, memberId: string, i: MeasureInput) {
  await getMemberRow(db, ctx, memberId);
  const row = {
    weightG: x(i.weightKg, 1000, 20, 300, "Weight in kg"), bodyFatX10: x(i.bodyFat, 10, 2, 70, "Body fat %"),
    chestMm: x(i.chest, 10, 40, 200, "Chest in cm"), waistMm: x(i.waist, 10, 40, 200, "Waist in cm"), hipsMm: x(i.hips, 10, 40, 200, "Hips in cm"),
    armsMm: x(i.arms, 10, 10, 80, "Arms in cm"), thighsMm: x(i.thighs, 10, 20, 120, "Thighs in cm"),
  };
  if (Object.values(row).every((v) => v == null)) throw new UserError("Enter at least one measurement.");
  const day = i.day || today();
  if (day > today()) throw new UserError("That date is in the future.");
  await db.insert(schema.measurements).values({ orgId: ctx.orgId, memberId, day, ...row, notes: i.notes || null, byUser: ctx.userId });
  await audit(db, ctx, "measurement.added", "member", memberId);
}

export const listMeasurements = (ctx: SCtx, memberId: string) =>
  db.select().from(schema.measurements).where(and(eq(schema.measurements.orgId, ctx.orgId), eq(schema.measurements.memberId, memberId))).orderBy(desc(schema.measurements.day), desc(schema.measurements.createdAt));

export async function setMemberPlans(ctx: SCtx, memberId: string, p: { workoutPlan: string | null; dietPlan: string | null }) {
  await getMemberRow(db, ctx, memberId);
  await db.update(schema.members).set({ workoutPlan: p.workoutPlan?.trim() || null, dietPlan: p.dietPlan?.trim() || null })
    .where(and(eq(schema.members.id, memberId), eq(schema.members.orgId, ctx.orgId)));
  await audit(db, ctx, "member.plans_updated", "member", memberId);
}

export const listTemplates = (ctx: SCtx) =>
  db.select().from(schema.planTemplates).where(eq(schema.planTemplates.orgId, ctx.orgId)).orderBy(schema.planTemplates.kind, schema.planTemplates.name);

export async function saveTemplate(ctx: SCtx, t: { id?: string | null; kind: "workout" | "diet"; name: string; body: string }) {
  if (t.name.trim().length < 2 || t.body.trim().length < 5) throw new UserError("Give the template a name and some content.");
  if (t.id) {
    const [r] = await db.update(schema.planTemplates).set({ kind: t.kind, name: t.name.trim(), body: t.body.trim() })
      .where(and(eq(schema.planTemplates.id, t.id), eq(schema.planTemplates.orgId, ctx.orgId))).returning();
    if (!r) throw new UserError("Template not found.");
    return r;
  }
  const [r] = await db.insert(schema.planTemplates).values({ orgId: ctx.orgId, kind: t.kind, name: t.name.trim(), body: t.body.trim() }).returning();
  return r;
}

export async function deleteTemplate(ctx: SCtx, id: string) {
  await db.delete(schema.planTemplates).where(and(eq(schema.planTemplates.id, id), eq(schema.planTemplates.orgId, ctx.orgId)));
}

/** Starter templates every new gym gets, so trainers aren't facing an empty box. */
export const STARTER_TEMPLATES: { kind: "workout" | "diet"; name: string; body: string }[] = [
  { kind: "workout", name: "Beginner full body, 3 days", body: "Mon, Wed, Fri\n\nWarm-up: 10 min treadmill or cycle\n1. Leg press 3 x 12\n2. Lat pulldown 3 x 12\n3. Chest press machine 3 x 12\n4. Seated row 3 x 12\n5. Shoulder press machine 3 x 10\n6. Plank 3 x 30 sec\nCool-down: 5 min walk and stretching" },
  { kind: "workout", name: "Push pull legs, 6 days", body: "Push (Mon, Thu): bench press 4x8, incline dumbbell press 3x10, shoulder press 3x10, lateral raise 3x15, triceps pushdown 3x12\nPull (Tue, Fri): deadlift 3x5, pull-ups or pulldown 4x8, barbell row 3x10, face pull 3x15, biceps curl 3x12\nLegs (Wed, Sat): squat 4x8, Romanian deadlift 3x10, leg press 3x12, leg curl 3x12, calf raise 4x15" },
  { kind: "workout", name: "Fat loss circuit, 4 days", body: "4 rounds, 40 sec work, 20 sec rest\n1. Kettlebell swing\n2. Goblet squat\n3. Push-ups\n4. Jump rope\n5. Dumbbell row\n6. Mountain climbers\nThen 20 min incline walk. Aim for 8,000 to 10,000 steps a day." },
  { kind: "diet", name: "Veg fat loss, about 1,600 kcal", body: "Early morning: warm water, 5 soaked almonds\nBreakfast: vegetable poha or 2 besan chillas with curd\nMid-morning: 1 fruit\nLunch: 2 rotis, 1 bowl dal, sabzi, salad\nEvening: green tea, roasted chana\nDinner: paneer or tofu bhurji 100 g with sabzi, 1 roti\nWater: 3 litres. Avoid sugar, fried snacks and sweet drinks." },
  { kind: "diet", name: "Non-veg muscle gain, about 2,600 kcal", body: "Breakfast: 4 egg whites + 2 whole eggs, 2 toasts, 1 banana\nMid-morning: peanut butter sandwich, milk\nLunch: 1.5 cups rice, 150 g chicken curry, dal, salad\nPre-workout: banana and black coffee\nPost-workout: whey or 250 ml milk with oats\nDinner: 3 rotis, 150 g fish or chicken, sabzi\nProtein target: about 1.8 g per kg of body weight." },
];

export async function ensureStarterTemplates(orgId: string) {
  const have = await db.select({ id: schema.planTemplates.id }).from(schema.planTemplates).where(eq(schema.planTemplates.orgId, orgId)).limit(1);
  if (!have.length) await db.insert(schema.planTemplates).values(STARTER_TEMPLATES.map((t) => ({ ...t, orgId })));
}
