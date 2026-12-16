import Link from "next/link";
import { requireCtx } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { fmtDate, today, weekday } from "@/lib/dates";
import { schedule } from "@/lib/services/classes";
import { Flash, type SP } from "@/components/ui";

export const metadata = { title: "Classes" };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default async function Classes({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const ctx = await requireCtx();
  const week = await schedule(ctx, 7);
  const t = today();
  return (
    <>
      <div className="top"><div><h1>Classes</h1><div className="sub">Next 7 days. Open a class to book members or see who's coming.</div></div>
        {can(ctx.role, "classes.manage") && <Link className="btn p" href="/classes/new">Add class</Link>}</div>
      <Flash sp={sp} />
      <div className="week">
        {week.map(({ day, slots }) => (
          <div key={day} className={"day" + (day === t ? " td" : "")}>
            <h3>{day === t ? "Today" : DAYS[weekday(day)]} <small>{fmtDate(day, false)}</small></h3>
            {slots.length ? slots.map((c) => (
              <Link key={c.id} className="cl" href={`/classes/${c.id}/${day}`}>
                <b>{c.name}</b>{c.startTime} · {c.durationMin} min<br />{c.trainer ?? "No trainer"}
                <div className="trk"><i className={c.booked >= c.capacity ? "" : "hl"} style={{ width: `${Math.min(100, (c.booked / c.capacity) * 100)}%` }} /></div>
                {c.booked}/{c.capacity} booked{c.waitlist ? `, ${c.waitlist} waiting` : ""}
              </Link>
            )) : <div className="empty">No classes</div>}
          </div>
        ))}
      </div>
    </>
  );
}
