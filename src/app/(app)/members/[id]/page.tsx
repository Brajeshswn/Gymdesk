import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { inr } from "@/lib/money";
import { addDays, daysBetween, fmtDate, today } from "@/lib/dates";
import { PAY_MODE_LABEL } from "@/lib/services/core";
import { listBranches, listPlans, listTrainers } from "@/lib/services/gym";
import { fillTemplate, memberProfile, whatsappLink } from "@/lib/services/members";
import { checkinAction, collectAction, freezeAction, renewAction, updateMemberAction } from "@/app/actions";
import { PlanAmount } from "@/components/client";
import { Chip, Flash, initials, type SP } from "@/components/ui";
import { MemberFields, PayFields } from "../form";

export const metadata = { title: "Member" };

export default async function MemberPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const ctx = await requireCtx();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const p = await memberProfile(ctx, id);
  if (!p) notFound();
  const [plans, branches, trainers] = await Promise.all([listPlans(ctx, true), listBranches(ctx), listTrainers(ctx)]);
  const { member: m, current: cur } = p;
  const t = today();
  const left = cur ? daysBetween(t, cur.end_date) : null;
  const visits = new Set(p.visits);
  const collect = can(ctx.role, "payments.collect");
  const msg = cur ? fillTemplate(ctx.org.reminderTemplate, { name: m.name.split(" ")[0], plan: cur.plan, gym: ctx.org.name, date: fmtDate(cur.end_date) }) : `Hi ${m.name.split(" ")[0]}, `;
  return (
    <>
      <div className="top">
        <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
          <div className="av">{initials(m.name)}</div>
          <div><h1>{m.name}</h1><div className="sub">{m.code} · {m.phone} · {p.branch?.name}</div></div>
          <Chip s={p.status} />
        </div>
        <div className="r">
          <form action={checkinAction}><input type="hidden" name="q" value={m.code} /><input type="hidden" name="back" value={`/members/${m.id}`} /><button className="btn" type="submit">Check in</button></form>
          <a className="btn" target="_blank" rel="noopener" href={whatsappLink(m.phone, msg)}>WhatsApp</a>
        </div>
      </div>
      <Flash sp={sp} />
      <div className="dl">
        <div><small>Plan</small>{cur?.plan ?? "None"}</div>
        <div><small>Valid</small>{cur ? `${fmtDate(cur.start_date, false)} – ${fmtDate(cur.end_date)}` : "—"}</div>
        <div><small>Days left</small>{left == null ? "—" : left < 0 ? `Ended ${-left} days ago` : left}</div>
        <div><small>Dues</small>{p.due > 0 ? <span className="due">{inr(p.due)}</span> : "None"}</div>
        <div><small>Trainer</small>{p.trainer ?? "—"}</div>
        <div><small>Goal</small>{m.goal ?? "—"}</div>
        <div><small>Member since</small>{fmtDate(m.joinedOn)}</div>
        <div><small>Visits, 30 days</small>{p.visits.filter((d) => d > addDays(t, -30)).length}</div>
      </div>
      <div className="strip" aria-label="Visits in the last 30 days" style={{ marginBottom: 20 }}>
        {Array.from({ length: 30 }, (_, i) => addDays(t, i - 29)).map((d) => <i key={d} className={visits.has(d) ? "y" : ""} title={fmtDate(d)} />)}
      </div>

      <div className="grid2">
        {collect && (
          <form action={renewAction} className="panel" id="renew">
            <h2>Renew or change plan</h2>
            <input type="hidden" name="memberId" value={m.id} />
            <div className="fg">
              <PlanAmount plans={plans.map((x) => ({ id: x.id, label: `${x.name} · ${inr(x.pricePaise)}`, price: x.pricePaise / 100 }))} defaultPlan={plans.find((x) => x.name === cur?.plan)?.id} allowDiscount={can(ctx.role, "payments.discount")} />
              <label>Starts on<input type="date" name="startDate" defaultValue={cur && cur.status === "active" && cur.end_date >= t ? addDays(cur.end_date, 1) : t} /></label>
              <PayFields />
            </div>
            <div className="act"><button className="btn p" type="submit">Renew and create invoice</button></div>
          </form>
        )}
        <div style={{ display: "grid", gap: 16 }}>
          {collect && p.due > 0 && (
            <form action={collectAction} className="panel">
              <h2>Collect dues</h2>
              <input type="hidden" name="memberId" value={m.id} />
              <div className="fg">
                <label>Amount (₹)<input name="amount" type="number" min={1} max={p.due / 100} step="1" defaultValue={p.due / 100} /></label>
                <PayFields />
              </div>
              <div className="act"><button className="btn p" type="submit">Record payment</button></div>
            </form>
          )}
          {collect && cur && (cur.status === "frozen" || (cur.status === "active" && cur.end_date >= t)) && (
            <form action={freezeAction} className="panel">
              <h2>{cur.status === "frozen" ? "Frozen since " + fmtDate(cur.frozen_on) : "Freeze membership"}</h2>
              <p className="sub">{cur.status === "frozen" ? "Unfreezing adds the frozen days to the end date." : "For travel or injury. The days frozen are added back when it is unfrozen."}</p>
              <input type="hidden" name="memberId" value={m.id} />
              <input type="hidden" name="op" value={cur.status === "frozen" ? "unfreeze" : "freeze"} />
              <button className="btn" type="submit">{cur.status === "frozen" ? "Unfreeze now" : "Freeze from today"}</button>
            </form>
          )}
        </div>

        <div className="panel"><h2>Invoices</h2><div className="list">
          {p.invoices.length ? p.invoices.map((i) => (
            <div className="li" key={i.id}><div className="t"><Link href={`/invoices/${i.id}`}><b>{i.number}</b></Link><small>{fmtDate(i.issued_on)} · {i.description}</small></div>
              <span>{inr(i.total_paise)}{i.paid < i.total_paise && <small className="due">{inr(i.total_paise - i.paid)} due</small>}</span></div>
          )) : <div className="empty">No invoices yet.</div>}
        </div></div>
        <div className="panel"><h2>Payments</h2><div className="list">
          {p.payments.length ? p.payments.map((y) => (
            <div className="li" key={y.id}><div className="t"><b>{inr(y.amount_paise)}</b><small>{fmtDate(y.paid_on)} · {PAY_MODE_LABEL[y.mode]} · {y.number}</small></div></div>
          )) : <div className="empty">No payments yet.</div>}
        </div></div>
        <div className="panel"><h2>Membership history</h2><div className="list">
          {p.memberships.map((x) => (
            <div className="li" key={x.id}><div className="t"><b>{x.plan}</b><small>{fmtDate(x.start_date, false)} – {fmtDate(x.end_date)}{x.discount_paise ? ` · ${inr(x.discount_paise)} off` : ""}</small></div><span className="sub">{x.status}</span></div>
          ))}
        </div></div>
        {can(ctx.role, "members.edit") && (
          <details className="panel">
            <summary>Edit details</summary>
            <form action={updateMemberAction} style={{ marginTop: 14 }}>
              <input type="hidden" name="id" value={m.id} />
              <MemberFields m={m} branches={branches} trainers={trainers} />
              <div className="act"><button className="btn p" type="submit">Save details</button></div>
            </form>
          </details>
        )}
      </div>
    </>
  );
}
