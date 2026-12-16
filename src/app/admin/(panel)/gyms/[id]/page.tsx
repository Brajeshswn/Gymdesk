import Link from "next/link";
import { notFound } from "next/navigation";
import { inr } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { ROLE_LABEL } from "@/lib/permissions";
import { yearPrice } from "@/lib/subscription";
import { gymDetail, listSaasPlans } from "@/lib/services/platform";
import { extendTrialAction, gymPlanAction, saasPaymentAction, supportAccessAction, suspendAction } from "../../../actions";
import { ConfirmButton } from "@/components/client";
import { Flash, type SP } from "@/components/ui";
import { GymChip } from "../status";

export const metadata = { title: "Gym" };
const ACTION: Record<string, string> = {
  "gym.onboarded": "Onboarded", "gym.plan_changed": "Plan changed", "gym.trial_extended": "Trial extended", "gym.suspended": "Suspended",
  "gym.reactivated": "Reactivated", "gym.payment_recorded": "Payment recorded", "support.opened": "Support session opened",
};

export default async function Gym({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [d, plans] = await Promise.all([gymDetail(id), listSaasPlans()]);
  if (!d) notFound();
  const { gym: g, invoices, audit, staff } = d;
  const price = g.plan ? (g.cycle === "annual" ? yearPrice(g.plan) : g.plan.monthPaise) : 0;
  const lim = g.plan?.memberLimit;
  return (
    <>
      <div className="top">
        <div><h1>{g.name}</h1><div className="sub">{g.city ?? "—"} · on Gym Desk since {fmtDate(new Date(g.createdAt).toISOString().slice(0, 10))}</div></div>
        <div className="r"><GymChip s={g.status} />
          <form action={supportAccessAction}><input type="hidden" name="orgId" value={g.id} /><ConfirmButton className="btn" message="Open this gym's app as its owner? This is logged.">Open as owner (support)</ConfirmButton></form>
        </div>
      </div>
      <Flash sp={sp} />
      <div className="dl">
        <div><small>Owner</small>{g.owner ?? "—"}</div>
        <div><small>Login email</small>{g.ownerEmail ?? "—"}</div>
        <div><small>Mobile</small>{g.ownerPhone ?? "—"}</div>
        <div><small>Plan</small>{g.plan?.name ?? "None"} · {g.cycle}</div>
        <div><small>{g.paidUntil ? "Paid until" : "Trial ends"}</small>{fmtDate(g.paidUntil ?? g.trialEndsOn)}</div>
        <div><small>Monthly revenue</small>{inr(g.mrr)}</div>
        <div><small>Active members</small>{g.members}{lim ? ` of ${lim}` : ""}</div>
        <div><small>Check-ins, 30 days</small>{g.checkins30}</div>
        <div><small>Staff logins</small>{g.staff}{g.plan?.staffLimit ? ` of ${g.plan.staffLimit}` : ""}</div>
        <div><small>Last active</small>{fmtDate(g.lastActive)}</div>
      </div>
      {lim ? <p className="sub">{g.members / lim > 0.9 ? "Close to the member limit: a good time to suggest an upgrade." : `${Math.round((g.members / lim) * 100)}% of the member limit used.`}</p> : null}
      <div className="grid2">
        <form action={saasPaymentAction} className="panel">
          <h2>Record a payment</h2>
          <input type="hidden" name="orgId" value={g.id} />
          <div className="fg">
            <label>Amount incl. 18% GST (₹)<input name="amount" type="number" min={1} step="1" defaultValue={price / 100} /></label>
            <label>Method<select name="mode">{["UPI", "Bank transfer", "Card", "Cash", "Cheque"].map((m) => <option key={m}>{m}</option>)}</select></label>
            <label>Reference<input name="reference" placeholder="UTR or transaction ID" /></label>
          </div>
          <p className="note">Creates a GST invoice from Gym Desk and moves paid-until forward by one {g.cycle === "annual" ? "year" : "month"}. Also lifts a suspension.</p>
          <div className="act"><button className="btn p" type="submit">Record payment</button></div>
        </form>
        <div style={{ display: "grid", gap: 16 }}>
          <form action={gymPlanAction} className="panel">
            <h2>Plan</h2>
            <input type="hidden" name="orgId" value={g.id} />
            <div className="fg">
              <label>Plan<select name="planId" defaultValue={g.plan?.id}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name} · {inr(p.monthPaise)}/month</option>)}</select></label>
              <label>Billing<select name="cycle" defaultValue={g.cycle}><option value="monthly">Monthly</option><option value="annual">Annual</option></select></label>
            </div>
            <div className="act"><button className="btn" type="submit">Save plan</button></div>
          </form>
          {!g.paidUntil && (
            <form action={extendTrialAction} className="panel">
              <h2>Trial</h2>
              <input type="hidden" name="orgId" value={g.id} />
              <label>Extend by days<input name="days" type="number" min={1} max={60} defaultValue={7} /></label>
              <div className="act"><button className="btn" type="submit">Extend trial</button></div>
            </form>
          )}
          <form action={suspendAction} className="panel">
            <h2>{g.status === "suspended" ? "Suspended" : "Suspend"}</h2>
            <input type="hidden" name="orgId" value={g.id} />
            <input type="hidden" name="suspend" value={g.status === "suspended" ? "0" : "1"} />
            {g.status !== "suspended" && <label>Reason, shown to the gym<input name="reason" placeholder="Unpaid since 1 Dec" /></label>}
            <p className="note">{g.status === "suspended" ? "Staff can't log in. Their data is kept." : "Signs out all staff and blocks logins. Data is kept."}</p>
            <div className="act">{g.status === "suspended"
              ? <button className="btn" type="submit">Reactivate</button>
              : <ConfirmButton className="btn d" message={`Suspend ${g.name}? All their staff will be signed out.`}>Suspend gym</ConfirmButton>}</div>
          </form>
        </div>
        <div className="panel"><h2>Subscription invoices</h2><div className="list">
          {invoices.length ? invoices.map((i) => (
            <div className="li" key={i.id}><div className="t"><Link href={`/admin/invoices/${i.id}`}><b>{i.number}</b></Link><small>{fmtDate(i.issuedOn)} · {i.mode}</small></div><b>{inr(i.totalPaise)}</b></div>
          )) : <div className="empty">No payments yet.</div>}
        </div></div>
        <div className="panel"><h2>Staff logins</h2><div className="list">
          {staff.map((u) => <div className="li" key={u.id}><div className="t"><b>{u.name}</b><small>{u.email}</small></div><span className="sub">{ROLE_LABEL[u.role]}{u.active ? "" : ", inactive"}</span></div>)}
        </div></div>
        <div className="panel"><h2>Admin activity</h2><div className="list">
          {audit.length ? audit.map((a, i) => (
            <div className="li" key={i}><div className="t">{ACTION[a.action] ?? a.action}<small>{new Date(a.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} · {a.admin ?? "System"}</small></div></div>
          )) : <div className="empty">Nothing yet.</div>}
        </div></div>
      </div>
    </>
  );
}
