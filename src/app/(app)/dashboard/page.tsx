import Link from "next/link";
import { requireCtx } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { inr } from "@/lib/money";
import { fmtDate, today } from "@/lib/dates";
import { dashboard } from "@/lib/services/reports";
import { schedule } from "@/lib/services/classes";
import { fillTemplate, whatsappLink } from "@/lib/services/members";
import { Flash, Kpi, type SP } from "@/components/ui";
import { messageCounts, whatsappApiReady } from "@/lib/services/automation";
import { baseUrl } from "@/lib/url";

export const metadata = { title: "Dashboard" };

const short = (p: number) => (p >= 1e7 ? "₹" + (p / 1e7).toFixed(1) + "L" : inr(p));

export default async function Dashboard({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const ctx = await requireCtx();
  const [d, week, wa] = await Promise.all([dashboard(ctx), schedule(ctx, 1), messageCounts(ctx)]);
  const money = can(ctx.role, "reports.view");
  const t = today();
  const base = await baseUrl();
  const month = new Date().toLocaleDateString("en-IN", { month: "long", timeZone: "Asia/Kolkata" });
  const mx = Math.max(1, ...d.revenue.map((r) => r.total));
  return (
    <div className="dash">
      <div className="top"><div><h1>Dashboard</h1><div className="sub">{ctx.org.name} · {fmtDate(t)}</div></div>
        <div className="r"><Link className="btn" href="/checkin">Check in</Link>{can(ctx.role, "members.edit") && <Link className="btn p" href="/members/new">Add member</Link>}</div></div>
      <Flash sp={sp} />
      {money && (
        <section className="hero">
          <div className="f">
            <div><div className="num">{inr(d.monthRevenue)}</div><p>collected so far in {month}</p></div>
            <p><b>{d.expiring} memberships</b> end in the next {ctx.org.reminderDays} days, worth about <b>{inr(d.renewValue)}</b> in renewals. {d.lapsed30} lapsed in the last 30 days.</p>
          </div>
          <div className="c"><h2>Collections, last 6 months</h2>
            <div className="cols">{d.revenue.map((r, i) => (
              <div key={r.key} className={i === d.revenue.length - 1 ? "hl" : ""}><b>{short(r.total)}</b><i style={{ height: `${(r.total / mx) * 80}%` }} />{r.label}</div>
            ))}</div>
          </div>
        </section>
      )}
      {can(ctx.role, "payments.collect") && (
        <div className="autopilot">
          <b className="dot">WhatsApp autopilot</b>
          <span>{wa.sentToday} sent today</span>
          {wa.queued > 0 && <span><b>{wa.queued}</b> waiting for you to send</span>}
          <span>Morning report: {wa.reportStatus === "sent" ? "sent" : wa.reportStatus === "queued" ? "ready to send" : ctx.org.dailyReport ? "goes out around 9 AM" : "off"}</span>
          <Link className="btn s" style={{ marginLeft: "auto" }} href="/whatsapp" title={whatsappApiReady() ? "Sending automatically" : "Tap-to-send mode"}>{wa.queued ? "Send now" : "Open"}</Link>
        </div>
      )}
      <div className="kpis">
        <Kpi label="Active members" value={d.active} href="/members?f=active" />
        <Kpi label="Checked in today" value={d.checkinsToday} href="/checkin" />
        <Kpi label="Ending soon" value={d.expiring} tone="w" href="/members?f=expiring" />
        {money && <Kpi label="Dues pending" value={inr(d.dues)} tone="x" href="/payments#dues" />}
        <Kpi label="Open leads" value={d.openLeads} href="/leads" />
      </div>
      <div className="grid3">
        <div className="panel"><h2>Renewals due</h2><div className="list">
          {d.expiringList.length ? d.expiringList.map((m) => (
            <div className="li" key={m.id}>
              <div className="t"><Link href={`/members/${m.id}`}><b>{m.name}</b></Link><small>{m.plan} · {m.end_date < t ? "ended" : "ends"} {fmtDate(m.end_date, false)}</small></div>
              <div className="ra"><Link className="btn s" href={`/members/${m.id}#renew`}>Renew</Link>
              <a className="btn s" target="_blank" rel="noopener" href={whatsappLink(m.phone, fillTemplate(ctx.org.reminderTemplate, { name: m.name.split(" ")[0], plan: m.plan, gym: ctx.org.name, date: fmtDate(m.end_date), link: `${base}/m/${m.token}#pay` }))}>Remind</a></div>
            </div>
          )) : <div className="empty">No renewals due this week.</div>}
        </div></div>
        <div className="panel"><h2>Today's classes</h2><div className="list">
          {week[0].slots.length ? week[0].slots.map((c) => (
            <div className="li" key={c.id}><div className="t"><Link href={`/classes/${c.id}/${t}`}><b>{c.startTime} {c.name}</b></Link><small>{c.trainer ?? "No trainer"} · {c.durationMin} min</small></div>
              <span className={"chip " + (c.booked >= c.capacity ? "expired" : "none")}>{c.booked}/{c.capacity}</span></div>
          )) : <div className="empty">No classes today.</div>}
        </div></div>
        <div className="panel"><h2>Lead follow-ups due</h2><div className="list">
          {d.followups.length ? d.followups.map((l) => (
            <div className="li" key={l.id}><div className="t"><b>{l.name}</b><small>{l.source} · <span className={l.follow_up_on < t ? "od" : ""}>{l.follow_up_on < t ? "overdue since " : "today, "}{fmtDate(l.follow_up_on, false)}</span></small></div>
              <a className="btn s" href={`tel:${l.phone.replace(/\s/g, "")}`}>Call</a></div>
          )) : <div className="empty">No follow-ups due.</div>}
        </div></div>
      </div>
    </div>
  );
}
