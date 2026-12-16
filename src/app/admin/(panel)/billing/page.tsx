import Link from "next/link";
import { inr } from "@/lib/money";
import { fmtDate, monthStart, today } from "@/lib/dates";
import { listSaasInvoices, platformOverview } from "@/lib/services/platform";
import { saasPaymentAction } from "../../actions";
import { Bars, Flash, Kpi, type SP } from "@/components/ui";

export const metadata = { title: "Billing" };

export default async function Billing({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const [inv, o] = await Promise.all([listSaasInvoices(300), platformOverview()]);
  const ms = monthStart(today());
  const month = inv.filter((i) => i.issued_on >= ms);
  const total = month.reduce((s, i) => s + i.total_paise, 0);
  const modes = [...new Set(inv.map((i) => i.mode))];
  return (
    <>
      <div className="top"><h1>Billing</h1></div>
      <Flash sp={sp} />
      <div className="kpis">
        <Kpi label="Collected this month" value={inr(total)} />
        <Kpi label="GST in it, 18%" value={inr(Math.round((total * 18) / 118))} />
        <Kpi label="Monthly recurring revenue" value={inr(o.mrr)} />
        <Kpi label="Gyms needing payment" value={o.overdue.length} tone="w" />
      </div>
      <div className="grid2" style={{ marginBottom: 18 }}>
        <div className="panel"><h2>Collections by method</h2><Bars rows={modes.map((m) => ({ label: m, v: inv.filter((i) => i.mode === m).reduce((s, i) => s + i.total_paise, 0) }))} fmt={inr} /></div>
        <div className="panel"><h2>Need a payment</h2><div className="list">
          {o.overdue.length ? o.overdue.map((g) => (
            <form className="li" key={g.id} action={saasPaymentAction}>
              <div className="t"><Link href={`/admin/gyms/${g.id}`}><b>{g.name}</b></Link><small>{g.plan?.name ?? "No plan"} · {g.paidUntil ? `due since ${fmtDate(g.paidUntil, false)}` : `trial ended ${fmtDate(g.trialEndsOn, false)}`}</small></div>
              <input type="hidden" name="orgId" value={g.id} /><input type="hidden" name="mode" value="Bank transfer" /><input type="hidden" name="back" value="/admin/billing" />
              <button className="btn s" type="submit">Record full payment</button>
            </form>
          )) : <div className="empty">Nobody is behind.</div>}
        </div></div>
      </div>
      <h2>Invoices to gyms</h2>
      {inv.length ? (
        <div className="tw"><table className="stack">
          <thead><tr><th>Invoice</th><th>Gym</th><th>Plan</th><th>Method</th><th className="r">Amount</th></tr></thead>
          <tbody>{inv.map((i) => (
            <tr key={i.id}><td data-l="Invoice"><Link href={`/admin/invoices/${i.id}`}>{i.number}</Link><br /><small className="sub">{fmtDate(i.issued_on)}</small></td>
              <td data-l="Gym"><Link href={`/admin/gyms/${i.org_id}`}>{i.gym}</Link></td><td data-l="Plan">{i.plan ?? "—"}</td><td data-l="Method">{i.mode}</td><td data-l="Amount" className="r"><b>{inr(i.total_paise)}</b></td></tr>
          ))}</tbody>
        </table></div>
      ) : <div className="empty">No invoices yet.</div>}
    </>
  );
}
