import Link from "next/link";
import { requireCtx } from "@/lib/auth";
import { inr } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { PAY_MODE_LABEL, type PayMode } from "@/lib/services/core";
import { reports, revenueByMonth } from "@/lib/services/reports";
import { Bars, Kpi } from "@/components/ui";

export const metadata = { title: "Reports" };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const hr = (h: number) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;

export default async function Reports() {
  const ctx = await requireCtx("reports.view");
  const [r, rev] = await Promise.all([reports(ctx), revenueByMonth(ctx, 12)]);
  const rate = r.renewal.ended ? Math.round((r.renewal.renewed / r.renewal.ended) * 100) : 0;
  const total90 = r.byPlan.reduce((s, x) => s + x.v, 0);
  const peak = Math.max(0, ...r.byHour.map((x) => x.v));
  return (
    <>
      <div className="top"><h1>Reports</h1></div>
      <div className="kpis">
        <Kpi label="Renewal rate, last 60 days" value={`${rate}%`} />
        <Kpi label="Collected, last 90 days" value={inr(total90)} />
        <Kpi label="Plans ended, not renewed" value={r.renewal.ended - r.renewal.renewed} tone="w" href="/members?f=expired" />
        <Kpi label="Paid up but no visit in 2 weeks" value={r.idle.length} tone="w" />
      </div>
      <div className="grid2">
        <div className="panel"><h2>Collections, last 12 months</h2><Bars rows={rev.map((x, i) => ({ label: x.label, v: x.total, hl: i === rev.length - 1 }))} fmt={inr} /></div>
        <div className="panel"><h2>By plan, last 90 days</h2><Bars rows={r.byPlan.map((x, i) => ({ ...x, hl: i === 0 }))} fmt={inr} /></div>
        <div className="panel"><h2>By payment mode, last 90 days</h2><Bars rows={r.byMode.map((x) => ({ label: PAY_MODE_LABEL[x.label as PayMode] ?? x.label, v: x.v }))} fmt={inr} /></div>
        <div className="panel"><h2>Busiest hours, average check-ins a day</h2><Bars rows={r.byHour.map((x) => ({ label: hr(x.h), v: x.v, hl: x.v === peak }))} fmt={(v) => v.toFixed(1)} /></div>
        <div className="panel"><h2>Average check-ins by weekday</h2><Bars rows={r.byWeekday.map((x) => ({ label: DAYS[x.wd], v: x.v }))} /></div>
        <div className="panel"><h2>New members by month</h2><Bars rows={r.joins.map((x) => ({ label: x.m, v: x.v }))} /></div>
        <div className="panel"><h2>Paid up but not coming</h2><p className="sub">These members are the likeliest not to renew. A call or a message from their trainer helps.</p>
          <div className="list">{r.idle.length ? r.idle.map((m) => (
            <div className="li" key={m.id}><div className="t"><Link href={`/members/${m.id}`}><b>{m.name}</b></Link><small>{m.code} · last visit {m.last_visit ? fmtDate(m.last_visit) : "never"}</small></div></div>
          )) : <div className="empty">Everyone has visited in the last 2 weeks.</div>}</div></div>
      </div>
    </>
  );
}
