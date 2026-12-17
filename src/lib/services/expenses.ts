import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { addDays, today } from "@/lib/dates";
import { audit, UserError, type PayMode, type SCtx } from "./core";

export const EXPENSE_CATEGORIES = ["Rent", "Salaries", "Electricity", "Equipment", "Maintenance", "Marketing", "Supplements stock", "Cleaning", "Internet and phone", "Other"] as const;

export async function addExpense(ctx: SCtx, e: { day: string; category: string; amountPaise: number; mode: PayMode; note?: string | null }) {
  if (e.amountPaise <= 0) throw new UserError("Enter an amount above zero.");
  if (!(EXPENSE_CATEGORIES as readonly string[]).includes(e.category)) throw new UserError("Pick a category.");
  if (e.day > today()) throw new UserError("That date is in the future.");
  const [r] = await db.insert(schema.expenses).values({ orgId: ctx.orgId, ...e, note: e.note || null, byUser: ctx.userId }).returning();
  await audit(db, ctx, "expense.added", "expense", r.id, { amount: e.amountPaise, category: e.category });
  return r;
}

export async function deleteExpense(ctx: SCtx, id: string) {
  const [r] = await db.delete(schema.expenses).where(and(eq(schema.expenses.id, id), eq(schema.expenses.orgId, ctx.orgId))).returning();
  if (!r) throw new UserError("Expense not found.");
  await audit(db, ctx, "expense.deleted", "expense", id, { amount: r.amountPaise, category: r.category });
}

export const listExpenses = (ctx: SCtx, from: string, to: string) =>
  db.select().from(schema.expenses).where(and(eq(schema.expenses.orgId, ctx.orgId), gte(schema.expenses.day, from), lte(schema.expenses.day, to)))
    .orderBy(desc(schema.expenses.day), desc(schema.expenses.createdAt));

/** Collections minus expenses, month by month: the owner's "am I making money" view. */
export async function profitByMonth(ctx: SCtx, months = 6) {
  const t = today();
  const [y, m] = t.split("-").map(Number);
  const keys = Array.from({ length: months }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (months - 1 - i), 1));
    return { key: d.toISOString().slice(0, 7), label: d.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" }) };
  });
  const from = keys[0].key + "-01";
  const [inc, exp, cats] = await Promise.all([
    db.execute<{ m: string; v: string }>(sql`select to_char(paid_on,'YYYY-MM') as m, sum(amount_paise) as v from payments where org_id = ${ctx.orgId} and paid_on >= ${from} group by 1`),
    db.execute<{ m: string; v: string }>(sql`select to_char(day,'YYYY-MM') as m, sum(amount_paise) as v from expenses where org_id = ${ctx.orgId} and day >= ${from} group by 1`),
    db.execute<{ category: string; v: string }>(sql`select category, sum(amount_paise) as v from expenses where org_id = ${ctx.orgId} and day >= ${addDays(t, -89)} group by 1 order by 2 desc`),
  ]);
  const get = (rows: { m: string; v: string }[], k: string) => Number(rows.find((r) => r.m === k)?.v ?? 0);
  return {
    months: keys.map((k) => ({ ...k, income: get(inc, k.key), expenses: get(exp, k.key), profit: get(inc, k.key) - get(exp, k.key) })),
    byCategory: cats.map((c) => ({ label: c.category, v: Number(c.v) })),
  };
}
