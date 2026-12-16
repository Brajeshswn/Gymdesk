import { inr } from "@/lib/money";
import { yearPrice } from "@/lib/subscription";
import { listGyms, listSaasPlans, type SaasPlan } from "@/lib/services/platform";
import { saasPlanAction } from "../../actions";
import { Flash, type SP } from "@/components/ui";

export const metadata = { title: "Subscription plans" };

export default async function Plans({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const [plans, gyms] = await Promise.all([listSaasPlans(), listGyms()]);
  return (
    <>
      <div className="top"><div><h1>Subscription plans</h1><div className="sub">What gyms pay for Gym Desk. Prices include 18% GST.</div></div></div>
      <Flash sp={sp} />
      <div className="pcards">
        {plans.map((p) => <PlanCard key={p.id} p={p} gyms={gyms.filter((g) => g.plan?.id === p.id && g.status !== "suspended").length} />)}
        <PlanCard />
      </div>
    </>
  );
}

function PlanCard({ p, gyms }: { p?: SaasPlan; gyms?: number }) {
  return (
    <form action={saasPlanAction} className="panel" style={p?.isDefault ? { borderColor: "var(--ok)" } : undefined}>
      {p && <input type="hidden" name="id" value={p.id} />}
      <h2>{p ? p.name : "New plan"}</h2>
      {p && <p className="sub" style={{ marginTop: -6 }}>{inr(p.monthPaise)}/month or {inr(yearPrice(p))}/year · {gyms} gyms{p.isDefault ? " · default for new gyms" : ""}{p.active ? "" : " · hidden"}</p>}
      <div className="fg">
        <label>Name<input name="name" required defaultValue={p?.name} /></label>
        <label>Monthly price (₹)<input name="month" type="number" min={0} required defaultValue={p ? p.monthPaise / 100 : ""} /></label>
        <label>Yearly price (₹), blank for 10 months<input name="year" type="number" min={0} defaultValue={p?.yearPaise ? p.yearPaise / 100 : ""} /></label>
        <label>Member limit, blank for none<input name="memberLimit" type="number" min={0} defaultValue={p?.memberLimit ?? ""} /></label>
        <label>Staff logins, blank for none<input name="staffLimit" type="number" min={0} defaultValue={p?.staffLimit ?? ""} /></label>
        <label>Offered<select name="active" defaultValue={p && !p.active ? "off" : "on"}><option value="on">Yes</option><option value="off">No, hidden</option></select></label>
      </div>
      <label style={{ marginTop: 12 }}>Features, one per line<textarea name="features" rows={4} defaultValue={p?.features.join("\n")} /></label>
      <label className="row" style={{ marginTop: 10 }}><input type="checkbox" name="isDefault" defaultChecked={p?.isDefault} />Default plan for new gyms' free trial</label>
      <div className="act"><button className="btn" type="submit">{p ? "Save plan" : "Add plan"}</button></div>
    </form>
  );
}
