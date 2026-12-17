import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { addDays, today } from "@/lib/dates";
import { toPaise } from "@/lib/money";
import { audit, UserError, type SCtx } from "./core";
import { listPlans } from "./gym";
import { activeMemberCount, gymLimits } from "./platform";

/*
 * Bring a gym's existing members across from a register, Excel sheet or another app.
 * The owner saves the sheet as CSV (or pastes it), checks the preview, then imports.
 * Current memberships come across as they are, without new invoices: those were billed before.
 * Dues still owed come across as an opening balance on the member, collected like any other due.
 */

export const IMPORT_COLUMNS = ["Name", "Mobile", "Email", "Gender", "Plan", "Start date", "End date", "Dues", "Member ID", "Notes"] as const;
export const IMPORT_MAX_ROWS = 3000;

const ALIASES: Record<string, (typeof IMPORT_COLUMNS)[number]> = {
  name: "Name", "member name": "Name", "full name": "Name",
  mobile: "Mobile", phone: "Mobile", "mobile number": "Mobile", "phone number": "Mobile", contact: "Mobile", whatsapp: "Mobile",
  email: "Email", "email id": "Email", gender: "Gender", sex: "Gender",
  plan: "Plan", package: "Plan", membership: "Plan", "plan name": "Plan",
  "start date": "Start date", start: "Start date", "joining date": "Start date", "join date": "Start date", from: "Start date",
  "end date": "End date", end: "End date", "expiry date": "End date", expiry: "End date", "valid till": "End date", to: "End date",
  dues: "Dues", due: "Dues", balance: "Dues", pending: "Dues", "pending amount": "Dues", "balance amount": "Dues",
  "member id": "Member ID", id: "Member ID", code: "Member ID", "member code": "Member ID", notes: "Notes", remarks: "Notes",
};

/** RFC 4180-ish CSV: quoted fields, doubled quotes, commas, semicolons or tabs as separators. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const first = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = first.includes("\t") ? "\t" : (first.split(";").length > first.split(",").length ? ";" : ",");
  const rows: string[][] = [];
  let row: string[] = [], f = "", q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"') { if (src[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
    } else if (c === '"' && f === "") q = true;
    else if (c === sep) { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(f); f = "";
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else f += c;
  }
  row.push(f);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows.map((r) => r.map((x) => x.trim()));
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** Accepts 2026-12-17, 17-12-2026, 17/12/26, 17.12.2026, 17 Dec 2026, 17-Dec-26 and Excel serial numbers. */
export function parseDate(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  const ok = (y: number, m: number, d: number) => {
    if (y < 100) y += 2000;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null;
  };
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return ok(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/); // Indian order: day first
  if (m) return ok(+m[3], +m[2], +m[1]);
  m = s.match(/^(\d{1,2})[-\s/]([A-Za-z]{3})[A-Za-z]*[-\s/,]+(\d{2,4})$/);
  if (m && MONTHS.includes(m[2].toLowerCase())) return ok(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  if (/^\d{5}$/.test(s)) return addDays("1899-12-30", +s); // Excel serial
  return null;
}

export function normPhone(v: string): string | null {
  let d = v.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d.length >= 7 && d.length <= 15 ? d : null;
}

export type ImportRow = {
  line: number; name: string; phone: string; email: string | null; gender: string | null; code: string | null; notes: string | null;
  planId: string | null; planName: string | null; start: string | null; end: string | null; duesPaise: number;
  error: string | null; warning: string | null;
};

export async function previewImport(ctx: SCtx, csv: string) {
  const grid = parseCsv(csv);
  if (grid.length < 2) throw new UserError("Add a header row and at least one member.");
  if (grid.length - 1 > IMPORT_MAX_ROWS) throw new UserError(`Import up to ${IMPORT_MAX_ROWS} members at a time.`);
  const header = grid[0].map((h) => ALIASES[h.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim()] ?? null);
  if (!header.includes("Name") || !header.includes("Mobile")) throw new UserError("The first row must name the columns, with at least Name and Mobile.");
  const col = (r: string[], k: (typeof IMPORT_COLUMNS)[number]) => { const i = header.indexOf(k); return i < 0 ? "" : (r[i] ?? "").trim(); };

  const plans = await listPlans(ctx);
  const byName = new Map(plans.map((p) => [p.name.toLowerCase(), p]));
  const existing = new Set((await db.select({ phone: schema.members.phone }).from(schema.members).where(eq(schema.members.orgId, ctx.orgId))).map((m) => normPhone(m.phone)));
  const existingCodes = new Set((await db.select({ code: schema.members.code }).from(schema.members).where(eq(schema.members.orgId, ctx.orgId))).map((m) => m.code.toUpperCase()));
  const seen = new Set<string>(), seenCodes = new Set<string>();
  const t = today();

  const rows: ImportRow[] = grid.slice(1).map((r, i) => {
    const row: ImportRow = {
      line: i + 2, name: col(r, "Name"), phone: col(r, "Mobile"), email: col(r, "Email") || null, gender: col(r, "Gender") || null,
      code: col(r, "Member ID").toUpperCase() || null, notes: col(r, "Notes") || null, planId: null, planName: col(r, "Plan") || null,
      start: null, end: null, duesPaise: 0, error: null, warning: null,
    };
    const fail = (e: string) => { row.error ??= e; return row; };
    if (row.name.length < 2) return fail("Name is missing.");
    const ph = normPhone(row.phone);
    if (!ph) return fail("Mobile number doesn't look right.");
    row.phone = ph;
    if (existing.has(ph)) return fail("Already a member with this mobile.");
    if (seen.has(ph)) return fail("Same mobile appears twice in the sheet.");
    seen.add(ph);
    if (row.code) {
      if (!/^[A-Z0-9-]{1,20}$/.test(row.code)) return fail("Member ID can only have letters, digits and dashes.");
      if (existingCodes.has(row.code) || seenCodes.has(row.code)) return fail(`Member ID ${row.code} is already used.`);
      seenCodes.add(row.code);
    }
    if (row.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) { row.warning = "Email ignored, it doesn't look right."; row.email = null; }
    const g = row.gender?.toLowerCase();
    row.gender = g ? (g.startsWith("m") ? "Male" : g.startsWith("f") ? "Female" : "Other") : null;
    const rawDue = col(r, "Dues").replace(/[₹,\s]|rs\.?/gi, "");
    if (rawDue) {
      if (!/^\d+(\.\d{1,2})?$/.test(rawDue)) return fail("Dues must be an amount, like 1500.");
      row.duesPaise = toPaise(rawDue);
    }
    if (row.planName) {
      const p = byName.get(row.planName.toLowerCase());
      if (!p) return fail(`No plan called "${row.planName}". Add it in Settings or change the sheet.`);
      row.planId = p.id; row.planName = p.name;
      const rs = col(r, "Start date"), re = col(r, "End date");
      row.start = parseDate(rs);
      row.end = parseDate(re);
      if (rs && !row.start) return fail(`Start date "${rs}" isn't a date. Use DD-MM-YYYY.`);
      if (re && !row.end) return fail(`End date "${re}" isn't a date. Use DD-MM-YYYY.`);
      if (!row.start && row.end) row.start = addDays(row.end, -(p.durationDays - 1));
      if (!row.start) row.start = t;
      if (!row.end) row.end = addDays(row.start, p.durationDays - 1);
      if (row.end < row.start) return fail("End date is before the start date.");
      if (row.start > addDays(t, 366)) return fail("Start date is more than a year away.");
    }
    return row;
  });
  const good = rows.filter((r) => !r.error);
  const activeAfter = good.filter((r) => r.end && r.end >= t).length;
  const lim = await gymLimits(ctx.orgId);
  const room = lim.memberLimit == null ? null : Math.max(0, lim.memberLimit - (await activeMemberCount(ctx.orgId)));
  return { rows, good: good.length, bad: rows.length - good.length, activeAfter, room, plan: lim.plan };
}

export async function commitImport(ctx: SCtx, csv: string) {
  const p = await previewImport(ctx, csv);
  if (!p.good) throw new UserError("No rows are ready to import. Fix the ones marked and try again.");
  if (p.room != null && p.activeAfter > p.room) {
    throw new UserError(`Your ${p.plan} plan has room for ${p.room} more active members, and this sheet has ${p.activeAfter}. Upgrade the plan or import fewer.`);
  }
  const t = today();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"member-code:" + ctx.orgId}))`);
    const r = await tx.execute<{ n: number | null }>(sql`
      select max(nullif(regexp_replace(code, '\\D', '', 'g'), '')::int) as n from members where org_id = ${ctx.orgId} and code ~ '^M\\d+$'`);
    let next = (r[0].n ?? 1000) + 1;
    const taken = new Set((await tx.select({ code: schema.members.code }).from(schema.members).where(eq(schema.members.orgId, ctx.orgId))).map((m) => m.code.toUpperCase()));
    let n = 0;
    for (const row of p.rows) {
      if (row.error) continue;
      let code = row.code;
      if (!code) { while (taken.has("M" + next)) next++; code = "M" + next++; }
      taken.add(code);
      const [m] = await tx.insert(schema.members).values({
        orgId: ctx.orgId, code, name: row.name, phone: row.phone, email: row.email, gender: row.gender,
        notes: row.notes, joinedOn: row.start && row.start < t ? row.start : t,
      }).returning({ id: schema.members.id });
      if (row.duesPaise > 0) {
        await tx.insert(schema.invoices).values({
          orgId: ctx.orgId, memberId: m.id, number: `OB/${code}`, issuedOn: t, kind: "opening", sac: "-",
          description: "Opening balance carried over from earlier records", taxablePaise: row.duesPaise, totalPaise: row.duesPaise, createdBy: ctx.userId,
        });
      }
      if (row.planId && row.start && row.end) {
        const plan = (await tx.select().from(schema.plans).where(and(eq(schema.plans.id, row.planId), eq(schema.plans.orgId, ctx.orgId))))[0];
        await tx.insert(schema.memberships).values({
          orgId: ctx.orgId, memberId: m.id, planId: row.planId, startDate: row.start, endDate: row.end,
          pricePaise: plan.pricePaise, discountPaise: 0, createdBy: ctx.userId, imported: true,
        });
      }
      n++;
    }
    await audit(tx, ctx, "members.imported", "member", null, { count: n });
    return { imported: n, skipped: p.bad };
  });
}

/** Used by tests and the admin: members created by an import. */
export const importedMembers = (ctx: SCtx, phones: string[]) =>
  db.select().from(schema.members).where(and(eq(schema.members.orgId, ctx.orgId), inArray(schema.members.phone, phones)));
