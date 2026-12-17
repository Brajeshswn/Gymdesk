import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { fmtDate, daysBetween, today, weekday } from "@/lib/dates";
import { inr } from "@/lib/money";
import { STATUS_LABEL } from "@/lib/status";
import { portalHome, qrSvg, upiLink } from "@/lib/services/portal";
import { memberBookAction, memberCancelAction, memberClaimAction } from "../actions";
import { Remember, RenewPicker, UpiBox } from "./client";

type P = { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | undefined>> };

export const viewport: Viewport = { themeColor: "#0b0c0c", width: "device-width", initialScale: 1 };
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { token } = await params;
  const d = await portalHome(token);
  return { title: d ? `${d.org.name} · My membership` : "Membership", manifest: `/m/${token}/manifest.webmanifest`, robots: { index: false } };
}

const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const kg = (g: number | null) => (g == null ? "" : (g / 1000).toFixed(1));
const cm = (mm: number | null) => (mm == null ? "" : (mm / 10).toFixed(1));

export default async function MemberApp({ params, searchParams }: P) {
  const { token } = await params;
  const sp = await searchParams;
  const d = await portalHome(token);
  if (!d) notFound();
  const { m, org, profile, week, plans, claims, bookings, measurements } = d;
  const t = today();
  const cur = profile.current;
  const left = cur && cur.end_date >= t ? daysBetween(t, cur.end_date) : 0;
  const card = await qrSvg(m.code, 180);
  const dueUpi = profile.due > 0 ? upiLink(org, profile.due, `${m.code} dues`) : null;
  const planOpts = await Promise.all(plans.map(async (p) => {
    const u = upiLink(org, p.pricePaise, `${m.code} ${p.name}`);
    return { id: p.id, name: p.name, price: p.pricePaise, days: p.durationDays, upi: u, qr: u ? await qrSvg(u, 200) : null };
  }));
  const mine = new Map(bookings.map((b) => [b.class_id + "|" + b.day, b]));
  const visits30 = profile.visits.filter((v) => v > String(new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10))).length;
  const wmax = Math.max(1, ...measurements.map((x) => x.weightG ?? 0));
  const wmin = Math.min(...measurements.filter((x) => x.weightG).map((x) => x.weightG!), wmax);
  return (
    <div className="mapp">
      <Remember token={token} />
      <header className="mhead"><b>{org.name}</b><span>My membership</span></header>
      {sp.ok && <div className="flash ok" role="status">{sp.ok}</div>}
      {sp.error && <div className="flash err" role="alert">{sp.error}</div>}

      <section className={"mcard " + profile.status}>
        <div>
          <small>Member</small><h1>{m.name}</h1><div className="mcode">{m.code}</div>
          <p>{cur ? <>{cur.plan} · {cur.end_date >= t ? <>valid till <b>{fmtDate(cur.end_date)}</b></> : <>ended {fmtDate(cur.end_date)}</>}</> : "No plan yet"}</p>
          <span className="mchip">{STATUS_LABEL[profile.status]}{cur && cur.end_date >= t ? ` · ${left} day${left === 1 ? "" : "s"} left` : ""}</span>
        </div>
        <div className="mqrcard" aria-label={`QR code for ${m.code}`} dangerouslySetInnerHTML={{ __html: card }} />
      </section>
      <p className="note mcenter">Show this QR at the desk, or scan the QR on the gym door to check in.</p>

      <div className="mstats">
        <div><b>{visits30}</b><span>visits in 30 days</span></div>
        <div><b>{profile.due > 0 ? inr(profile.due) : "₹0"}</b><span>dues</span></div>
        <div><b>{bookings.length}</b><span>classes booked</span></div>
      </div>

      <section className="msec" id="pay">
        {claims.length > 0 && <div className="flash warn">Payment of {inr(claims.reduce((s, c) => s + c.amountPaise, 0))} sent for confirmation (UTR {claims.map((c) => c.utr).join(", ")}).</div>}
        {profile.due > 0 ? (
          <><h2>Pay your dues</h2><p>You owe <b>{inr(profile.due)}</b>.</p>
            <UpiBox upi={dueUpi} qr={dueUpi ? await qrSvg(dueUpi, 200) : null} amount={profile.due} token={token} action={memberClaimAction} /></>
        ) : (
          <><h2>{profile.status === "expired" || profile.status === "none" ? "Renew your membership" : "Renew early"}</h2>
            <p className="note" style={{ marginTop: 0 }}>{cur && cur.end_date >= t ? `Your new plan starts after ${fmtDate(cur.end_date)}, so you don't lose any days.` : "Pick a plan and pay by UPI."}</p>
            <RenewPicker plans={planOpts} token={token} action={memberClaimAction} /></>
        )}
      </section>

      <section className="msec" id="classes">
        <h2>Book a class</h2>
        {week.every((w) => !w.slots.length) ? <p className="note">No classes this week.</p> : week.map((w) => w.slots.length > 0 && (
          <div key={w.day} className="mday">
            <h3>{w.day === t ? "Today" : DAY[weekday(w.day)]} <span>{fmtDate(w.day, false)}</span></h3>
            {w.slots.map((c) => {
              const b = mine.get(c.id + "|" + w.day);
              const full = c.booked >= c.capacity;
              return (
                <div className="mslot" key={c.id}>
                  <div><b>{c.startTime} {c.name}</b><small>{c.trainer ?? ""}{c.trainer ? " · " : ""}{c.durationMin} min · {full ? `full${c.waitlist ? `, ${c.waitlist} waiting` : ""}` : `${c.capacity - c.booked} spots left`}</small></div>
                  {b ? (
                    <form action={memberCancelAction}><input type="hidden" name="token" value={token} /><input type="hidden" name="bookingId" value={b.id} />
                      <span className={"chip " + (b.status === "waitlist" ? "expiring" : "active")}>{b.status === "waitlist" ? "Waitlist" : "Booked"}</span> <button className="btn s" type="submit">Cancel</button></form>
                  ) : (
                    <form action={memberBookAction}><input type="hidden" name="token" value={token} /><input type="hidden" name="classId" value={c.id} /><input type="hidden" name="day" value={w.day} />
                      <button className="btn s p" type="submit" disabled={!cur || cur.end_date < w.day}>{full ? "Join waitlist" : "Book"}</button></form>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </section>

      {(m.workoutPlan || m.dietPlan) && (
        <section className="msec">
          {m.workoutPlan && <><h2>My workout plan</h2><p className="mpre">{m.workoutPlan}</p></>}
          {m.dietPlan && <><h2 style={{ marginTop: 18 }}>My diet plan</h2><p className="mpre">{m.dietPlan}</p></>}
          {profile.trainer && <p className="note">From your trainer, {profile.trainer}.</p>}
        </section>
      )}

      {measurements.length > 0 && (
        <section className="msec">
          <h2>My progress</h2>
          {measurements.some((x) => x.weightG) && (
            <div className="mtrend" aria-label="Weight over time">{measurements.filter((x) => x.weightG).map((x) => (
              <div key={x.id}><b>{kg(x.weightG)}</b><i style={{ height: `${20 + ((x.weightG! - wmin) / Math.max(1, wmax - wmin)) * 60}%` }} /><small>{fmtDate(x.day, false)}</small></div>
            ))}</div>
          )}
          <div className="tw"><table>
            <thead><tr><th>Date</th><th>Weight kg</th><th>Body fat %</th><th>Waist cm</th><th>Chest cm</th><th>Arms cm</th></tr></thead>
            <tbody>{[...measurements].reverse().map((x) => (
              <tr key={x.id}><td>{fmtDate(x.day, false)}</td><td>{kg(x.weightG)}</td><td>{x.bodyFatX10 == null ? "" : (x.bodyFatX10 / 10).toFixed(1)}</td><td>{cm(x.waistMm)}</td><td>{cm(x.chestMm)}</td><td>{cm(x.armsMm)}</td></tr>
            ))}</tbody>
          </table></div>
        </section>
      )}

      <section className="msec">
        <h2>History</h2>
        <div className="list">{profile.payments.slice(0, 6).map((p) => (
          <div className="li" key={p.id}><div className="t"><b>{inr(p.amount_paise)}</b><small>{fmtDate(p.paid_on)} · {p.number}</small></div></div>
        ))}{!profile.payments.length && <p className="note">No payments yet.</p>}</div>
      </section>
      <footer className="mfoot">Add this page to your home screen to open it like an app. Keep the link private: it is your membership.</footer>
    </div>
  );
}
