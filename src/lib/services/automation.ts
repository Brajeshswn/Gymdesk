import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { addDays, fmtDate, today } from "@/lib/dates";
import { inr } from "@/lib/money";
import { canUseApp, gymStatus } from "@/lib/subscription";
import { UserError, type SCtx, type Org } from "./core";
import { fillTemplate } from "./members";
import { getPlatform } from "./platform";
import { baseUrlNoRequest } from "@/lib/url";

/*
 * WhatsApp autopilot. Once a day (Vercel Cron, around 9 AM IST) every active gym gets:
 *  - a renewal reminder for each membership ending within its reminder window, once per membership;
 *  - an "it ended" nudge for memberships that lapsed in the last 3 days and were not renewed;
 *  - a morning report for the owner.
 * With the WhatsApp Business (Cloud) API configured the messages go out by themselves. Without it they
 * wait in the gym's WhatsApp outbox, where the desk sends each one with a tap.
 */

export type MsgKind = "renewal" | "expired" | "report";
export const KIND_LABEL: Record<MsgKind, string> = { renewal: "Renewal reminder", expired: "Membership ended", report: "Owner's daily report" };

const env = (k: string) => process.env[k]?.trim() || "";
export const whatsappApiReady = () => !!(env("WHATSAPP_TOKEN") && env("WHATSAPP_PHONE_NUMBER_ID"));

/** Digits only, with India's 91 added to 10-digit numbers. */
export function waNumber(phone: string) {
  let d = phone.replace(/\D/g, "");
  if (d.length === 10) d = "91" + d;
  return d;
}

type Outgoing = { kind: MsgKind; to: string; body: string; params: string[] };

/**
 * Sends through Meta's WhatsApp Cloud API. Business-started chats must use pre-approved templates,
 * so each kind maps to a template whose body takes the params in order.
 */
async function sendViaApi(m: Outgoing): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const tpl = { renewal: env("WHATSAPP_TEMPLATE_RENEWAL"), expired: env("WHATSAPP_TEMPLATE_EXPIRED"), report: env("WHATSAPP_TEMPLATE_REPORT") }[m.kind];
  const message = tpl
    ? { type: "template", template: { name: tpl, language: { code: env("WHATSAPP_TEMPLATE_LANG") || "en" }, components: [{ type: "body", parameters: m.params.map((text) => ({ type: "text", text })) }] } }
    : { type: "text", text: { body: m.body } };
  try {
    const res = await fetch(`https://graph.facebook.com/${env("WHATSAPP_API_VERSION") || "v21.0"}/${env("WHATSAPP_PHONE_NUMBER_ID")}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env("WHATSAPP_TOKEN")}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: waNumber(m.to), ...message }),
      signal: AbortSignal.timeout(10_000),
    });
    const j = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string } };
    if (res.ok && j.messages?.[0]?.id) return { ok: true, id: j.messages[0].id };
    return { ok: false, error: j.error?.message || `WhatsApp API answered ${res.status}` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not reach WhatsApp" };
  }
}

async function deliver(id: string, m: Outgoing) {
  if (!whatsappApiReady()) return "queued";
  const r = await sendViaApi(m);
  await db.update(schema.messages).set(r.ok
    ? { status: "sent", channel: "api", providerId: r.id, sentAt: new Date(), error: null }
    : { status: "failed", channel: "api", error: r.error }).where(eq(schema.messages.id, id));
  return r.ok ? "sent" : "failed";
}

/** Queues a message once per dedupe key and tries to send it. Returns null when it already existed. */
async function enqueue(org: Org, day: string, key: string, memberId: string | null, toName: string, m: Outgoing) {
  const [row] = await db.insert(schema.messages).values({
    orgId: org.id, memberId, kind: m.kind, dedupeKey: key, toName, toPhone: m.to, body: m.body, params: m.params, forDay: day,
  }).onConflictDoNothing().returning({ id: schema.messages.id });
  if (!row) return null;
  return deliver(row.id, m);
}

export type MorningReport = {
  active: number; endingSoon: number; endedWeek: number; dues: number;
  collectedYesterday: number; checkinsYesterday: number; renewalsQueued: number;
};

export async function morningReport(org: Org, day = today()): Promise<MorningReport> {
  const y = addDays(day, -1);
  const [r] = await db.execute<{ active: string; ending: string; ended: string; dues: string; collected: string; visits: string }>(sql`
    with cur as (
      select distinct on (x.member_id) x.member_id, x.end_date, x.status from memberships x
      where x.org_id = ${org.id} and x.status <> 'cancelled' order by x.member_id, x.end_date desc)
    select
      (select count(*) from cur where status = 'active' and end_date >= ${day}) as active,
      (select count(*) from cur where status = 'active' and end_date between ${day} and ${addDays(day, org.reminderDays)}) as ending,
      (select count(*) from cur where status = 'active' and end_date between ${addDays(day, -7)} and ${y}) as ended,
      (select coalesce(sum(total_paise),0) from invoices where org_id = ${org.id}) - (select coalesce(sum(amount_paise),0) from payments where org_id = ${org.id}) as dues,
      (select coalesce(sum(amount_paise),0) from payments where org_id = ${org.id} and paid_on = ${y}) as collected,
      (select count(*) from checkins where org_id = ${org.id} and day = ${y}) as visits`);
  const [q] = await db.execute<{ n: string }>(sql`select count(*) as n from messages where org_id = ${org.id} and for_day = ${day} and kind <> 'report'`);
  return {
    active: Number(r.active), endingSoon: Number(r.ending), endedWeek: Number(r.ended), dues: Number(r.dues),
    collectedYesterday: Number(r.collected), checkinsYesterday: Number(r.visits), renewalsQueued: Number(q.n),
  };
}

export function reportText(org: Org, day: string, r: MorningReport) {
  return [
    `Good morning! ${org.name} report for ${fmtDate(day)}`,
    `Active memberships: ${r.active}`,
    `Ending in ${org.reminderDays} days: ${r.endingSoon}`,
    `Ended in the last 7 days: ${r.endedWeek}`,
    `Dues pending: ${inr(r.dues)}`,
    `Collected yesterday: ${inr(r.collectedYesterday)}`,
    `Check-ins yesterday: ${r.checkinsYesterday}`,
    `Reminders going out today: ${r.renewalsQueued}`,
  ].join("\n");
}

async function ownerContact(org: Org) {
  if (org.reportPhone) return { name: "Owner", phone: org.reportPhone };
  const [o] = await db.select({ name: schema.users.name, phone: schema.users.phone }).from(schema.users)
    .where(and(eq(schema.users.orgId, org.id), eq(schema.users.role, "owner"), eq(schema.users.active, true))).orderBy(schema.users.createdAt).limit(1);
  return o?.phone ? { name: o.name, phone: o.phone } : null;
}

export type RunResult = { reminders: number; expired: number; report: boolean; sent: number; queued: number; failed: number };

/** Today's automatic messages for one gym. Safe to run many times a day: nothing is sent twice. */
export async function runGymAutomation(org: Org, day = today()): Promise<RunResult> {
  const res: RunResult = { reminders: 0, expired: 0, report: false, sent: 0, queued: 0, failed: 0 };
  const count = (s: string | null) => { if (s === "sent") res.sent++; else if (s === "failed") res.failed++; else if (s === "queued") res.queued++; return s !== null; };

  if (org.autoReminders || org.expiryNotice) {
    const due = await db.execute<{ ms_id: string; member_id: string; name: string; phone: string; plan: string; end_date: string; token: string }>(sql`
      select cur.id as ms_id, m.id as member_id, m.name, m.phone, m.portal_token as token, p.name as plan, cur.end_date::text from members m
      join lateral (select * from memberships x where x.member_id = m.id and x.status <> 'cancelled' order by x.end_date desc limit 1) cur on true
      join plans p on p.id = cur.plan_id
      where m.org_id = ${org.id} and cur.status = 'active'
        and cur.end_date between ${addDays(day, -3)} and ${addDays(day, org.reminderDays)}
      order by cur.end_date`);
    for (const d of due) {
      const ended = d.end_date < day;
      if (ended ? !org.expiryNotice : !org.autoReminders) continue;
      const v = { name: d.name.split(" ")[0], plan: d.plan, gym: org.name, date: fmtDate(d.end_date), link: `${baseUrlNoRequest()}/m/${d.token}#pay` };
      const kind: MsgKind = ended ? "expired" : "renewal";
      const body = fillTemplate(ended ? org.expiredTemplate : org.reminderTemplate, v);
      if (count(await enqueue(org, day, `${kind}:${d.ms_id}`, d.member_id, d.name, { kind, to: d.phone, body, params: [v.name, v.plan, v.gym, v.date, v.link] }))) {
        if (ended) res.expired++; else res.reminders++;
      }
    }
  }

  if (org.dailyReport) {
    const owner = await ownerContact(org);
    if (owner) {
      const r = await morningReport(org, day);
      const params = [org.name, fmtDate(day), String(r.active), String(r.endingSoon), String(r.endedWeek), inr(r.dues), inr(r.collectedYesterday), String(r.checkinsYesterday)];
      res.report = count(await enqueue(org, day, `report:${day}`, null, owner.name, { kind: "report", to: owner.phone, body: reportText(org, day, r), params }));
    }
  }
  return res;
}

/** The daily cron: every gym that is allowed to use the app. */
export async function runAllGyms(day = today()) {
  const platform = await getPlatform();
  const orgs = await db.select().from(schema.orgs);
  const out = { gyms: 0, reminders: 0, expired: 0, reports: 0, sent: 0, queued: 0, failed: 0, errors: [] as string[] };
  for (const org of orgs) {
    if (!canUseApp(gymStatus(org, day, platform.graceDays))) continue;
    try {
      const r = await runGymAutomation(org, day);
      out.gyms++; out.reminders += r.reminders; out.expired += r.expired; out.reports += r.report ? 1 : 0;
      out.sent += r.sent; out.queued += r.queued; out.failed += r.failed;
    } catch (e) {
      out.errors.push(`${org.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return out;
}

// ---------- the gym's WhatsApp outbox ----------

export async function listMessages(ctx: SCtx, status: "queued" | "sent" | "failed" | "all" = "queued", limit = 100) {
  const where = status === "all" ? eq(schema.messages.orgId, ctx.orgId) : and(eq(schema.messages.orgId, ctx.orgId), eq(schema.messages.status, status));
  return db.select().from(schema.messages).where(where).orderBy(desc(schema.messages.forDay), desc(schema.messages.createdAt)).limit(limit);
}

export async function messageCounts(ctx: SCtx, day = today()) {
  const [r] = await db.execute<{ queued: string; sent_today: string; failed: string; report_status: string | null; report_at: Date | null }>(sql`
    select count(*) filter (where status = 'queued') as queued,
      count(*) filter (where status = 'sent' and for_day = ${day}) as sent_today,
      count(*) filter (where status = 'failed') as failed,
      (select status from messages where org_id = ${ctx.orgId} and dedupe_key = ${"report:" + day}) as report_status,
      (select coalesce(sent_at, created_at) from messages where org_id = ${ctx.orgId} and dedupe_key = ${"report:" + day}) as report_at
    from messages where org_id = ${ctx.orgId}`);
  return { queued: Number(r.queued), sentToday: Number(r.sent_today), failed: Number(r.failed), reportStatus: r.report_status, reportAt: r.report_at };
}

async function ownMessage(ctx: SCtx, id: string) {
  const [m] = await db.select().from(schema.messages).where(and(eq(schema.messages.id, id), eq(schema.messages.orgId, ctx.orgId)));
  if (!m) throw new UserError("That message was not found.");
  return m;
}

/** The desk sent it by hand (wa.me) or chose not to. */
export async function markMessage(ctx: SCtx, id: string, status: "sent" | "skipped") {
  await ownMessage(ctx, id);
  await db.update(schema.messages).set({ status, channel: "manual", sentAt: status === "sent" ? new Date() : null }).where(eq(schema.messages.id, id));
}

/** Try a failed or waiting message again through the API. */
export async function retryMessage(ctx: SCtx, id: string) {
  const m = await ownMessage(ctx, id);
  if (!whatsappApiReady()) throw new UserError("Automatic sending isn't connected yet. Use Send on WhatsApp instead.");
  return deliver(m.id, { kind: m.kind as MsgKind, to: m.toPhone, body: m.body, params: m.params });
}


/** Super Admin: messaging across all gyms. */
export async function platformMessageStats(day = today()) {
  const [r] = await db.execute<{ sent7: string; queued: string; failed7: string }>(sql`
    select count(*) filter (where status = 'sent' and for_day > ${addDays(day, -7)}) as sent7,
      count(*) filter (where status = 'queued') as queued,
      count(*) filter (where status = 'failed' and for_day > ${addDays(day, -7)}) as failed7
    from messages`);
  return { sent7: Number(r.sent7), queued: Number(r.queued), failed7: Number(r.failed7) };
}
