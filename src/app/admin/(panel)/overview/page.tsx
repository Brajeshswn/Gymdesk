import Link from "next/link";
import { inr } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { platformOverview } from "@/lib/services/platform";
import { Bars, Kpi } from "@/components/ui";
import { GymChip } from "../gyms/status";
import { platformMessageStats, whatsappApiReady } from "@/lib/services/automation";

export const metadata = { title: "Super Admin" };

export default async function Overview() {
  const [o, wa] = await Promise.all([platformOverview(), platformMessageStats()]);
  const mx = Math.max(1, ...o.months.map((m) => m.total));
  const plans = new Map<string, number>();
  for (const g of o.gyms) if (g.plan && g.mrr) plans.set(g.plan.name, (plans.get(g.plan.name) ?? 0) + g.mrr);
  return (
    <>
      <div className="top"><div><h1>Super Admin</h1><div className="sub">All gyms on Gym Desk</div></div><Link className="btn p" href="/admin/gyms/new">Onboard a gym</Link></div>
      <section className="hero">
        <div className="f">
          <div><div className="num">{inr(o.mrr)}</div><p>monthly recurring revenue from {o.count.active + o.count.pastDue} paying gyms</p></div>
          <p><b>{o.count.trial} gyms on trial</b>, {o.trialsEnding.length} ending this week. <b>{o.overdue.length} gyms</b> need a payment.</p>
        </div>
        <div className="c"><h2>Subscription collections, last 6 months</h2>
          <div className="cols">{o.months.map((m, i) => (
            <div key={m.key} className={i === o.months.length - 1 ? "hl" : ""}><b>{inr(m.total)}</b><i style={{ height: `${(m.total / mx) * 80}%` }} />{m.label}</div>
          ))}</div>
        </div>
      </section>
      <div className="kpis">
        <Kpi label="Gyms on the platform" value={o.count.total} href="/admin/gyms" />
        <Kpi label="Paying" value={o.count.active} href="/admin/gyms?status=active" />
        <Kpi label="On trial" value={o.count.trial} href="/admin/gyms?status=trial" />
        <Kpi label="Payment due or locked" value={o.count.pastDue} tone="w" href="/admin/gyms?status=past_due" />
        <Kpi label="Active members managed" value={o.members.toLocaleString("en-IN")} />
        <Kpi label="Check-ins, 30 days" value={o.checkins30.toLocaleString("en-IN")} />
      </div>
      <div className="autopilot">
        <b className="dot">WhatsApp autopilot</b>
        <span>{whatsappApiReady() ? "Business API connected: messages send automatically" : "Business API not connected: gyms send with one tap"}</span>
        <span>{wa.sent7.toLocaleString("en-IN")} sent in 7 days</span>
        <span>{wa.queued.toLocaleString("en-IN")} waiting at gyms</span>
        {wa.failed7 > 0 && <span className="od">{wa.failed7} failed in 7 days</span>}
      </div>
      <div className="grid3">
        <div className="panel"><h2>Trials ending this week</h2><div className="list">
          {o.trialsEnding.length ? o.trialsEnding.map((g) => (
            <div className="li" key={g.id}><div className="t"><Link href={`/admin/gyms/${g.id}`}><b>{g.name}</b></Link><small>{g.city ?? "—"} · ends {fmtDate(g.trialEndsOn, false)} · {g.members} members added</small></div></div>
          )) : <div className="empty">No trials end this week.</div>}
        </div></div>
        <div className="panel"><h2>Need a payment</h2><div className="list">
          {o.overdue.length ? o.overdue.map((g) => (
            <div className="li" key={g.id}><div className="t"><Link href={`/admin/gyms/${g.id}`}><b>{g.name}</b></Link><small>{g.plan?.name ?? "No plan"} · {g.paidUntil ? `due since ${fmtDate(g.paidUntil, false)}` : `trial ended ${fmtDate(g.trialEndsOn, false)}`}</small></div><GymChip s={g.status} /></div>
          )) : <div className="empty">Nobody is behind.</div>}
        </div></div>
        <div className="panel"><h2>Revenue by plan</h2>
          <Bars rows={[...plans].map(([label, v]) => ({ label, v }))} fmt={(v) => inr(v) + "/mo"} />
          <h3 style={{ margin: "18px 0 8px" }}>New gyms by month</h3>
          <Bars rows={o.months.map((m) => ({ label: m.label, v: m.signups }))} />
        </div>
      </div>
    </>
  );
}
