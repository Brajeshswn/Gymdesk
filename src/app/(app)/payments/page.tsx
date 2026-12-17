import Link from "next/link";
import { requireCtx } from "@/lib/auth";
import { inr } from "@/lib/money";
import { fmtDate, monthStart, today } from "@/lib/dates";
import { PAY_MODES, PAY_MODE_LABEL, type PayMode } from "@/lib/services/core";
import { duesList, gstRegister, paymentsList } from "@/lib/services/reports";
import { collectAction, decideClaimAction } from "@/app/actions";
import { pendingClaims } from "@/lib/services/portal";
import { Bars, Flash, Kpi, type SP } from "@/components/ui";

export const metadata = { title: "Payments and GST" };

export default async function Payments({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const ctx = await requireCtx("payments.collect");
  const t = today();
  const from = sp.from || monthStart(t), to = sp.to || t;
  const mode = PAY_MODES.includes(sp.mode as PayMode) ? sp.mode : undefined;
  const [pays, dues, reg, claims] = await Promise.all([
    paymentsList(ctx, { q: sp.q, mode, from, to, limit: 500 }), duesList(ctx), gstRegister(ctx, from, to), pendingClaims(ctx),
  ]);
  const total = pays.reduce((s, p) => s + p.amount_paise, 0);
  const sum = (k: "taxable_paise" | "cgst_paise" | "sgst_paise" | "igst_paise" | "total_paise") => reg.reduce((s, r) => s + r[k], 0);
  const csv = [["Invoice", "Date", "Member", "SAC", "Taxable", "CGST", "SGST", "IGST", "Total"], ...reg.map((r) => [r.number, r.issued_on, r.member, r.sac, r.taxable_paise / 100, r.cgst_paise / 100, r.sgst_paise / 100, r.igst_paise / 100, r.total_paise / 100])]
    .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
  return (
    <>
      <div className="top"><h1>Payments and GST</h1></div>
      <Flash sp={sp} />
      {claims.length > 0 && (
        <div className="panel" style={{ marginBottom: 16, borderColor: "var(--amb)" }}>
          <h2>UPI payments to confirm ({claims.length})</h2>
          <p className="sub" style={{ marginTop: 0 }}>Members paid from their app. Check the UTR in your bank or UPI business app, then confirm. Confirming records the payment and the invoice.</p>
          <div className="list">{claims.map((c) => (
            <div className="li" key={c.id}>
              <div className="t"><Link href={`/members/${c.member_id}`}><b>{c.name}</b></Link><small>{c.code} · {inr(c.amount_paise)} {c.plan ? `for ${c.plan} renewal` : "towards dues"} · UTR {c.utr}</small></div>
              <form action={decideClaimAction} style={{ display: "flex", gap: 6 }}><input type="hidden" name="id" value={c.id} />
                <button className="btn s p" name="op" value="confirm" type="submit">Received</button><button className="btn s" name="op" value="reject" type="submit">Not received</button></form>
            </div>
          ))}</div>
        </div>
      )}
      <form className="bar" action="/payments">
        <label>From<input type="date" name="from" defaultValue={from} /></label>
        <label>To<input type="date" name="to" defaultValue={to} /></label>
        <label>Mode<select name="mode" defaultValue={mode ?? ""}><option value="">All</option>{PAY_MODES.map((m) => <option key={m} value={m}>{PAY_MODE_LABEL[m]}</option>)}</select></label>
        <label style={{ flex: "1 1 200px" }}>Search<input type="search" name="q" defaultValue={sp.q ?? ""} placeholder="Member or invoice number" /></label>
        <button className="btn" type="submit" style={{ alignSelf: "flex-end" }}>Show</button>
      </form>
      <div className="kpis">
        <Kpi label="Collected in period" value={inr(total)} />
        <Kpi label="Invoiced, before GST" value={inr(sum("taxable_paise"))} />
        <Kpi label="GST on invoices" value={inr(sum("cgst_paise") + sum("sgst_paise") + sum("igst_paise"))} />
        <Kpi label="Dues pending" value={inr(dues.reduce((s, d) => s + Number(d.due), 0))} tone="x" />
      </div>
      <div className="grid2" style={{ marginBottom: 18 }}>
        <div className="panel"><h2>By payment mode</h2>
          <Bars rows={PAY_MODES.map((m) => ({ label: PAY_MODE_LABEL[m], v: pays.filter((p) => p.mode === m).reduce((s, p) => s + p.amount_paise, 0), hl: m === "upi" }))} fmt={inr} />
        </div>
        <div className="panel" id="dues"><h2>Pending dues</h2><div className="list" style={{ maxHeight: 360, overflow: "auto" }}>
          {dues.length ? dues.map((d) => (
            <form className="li" key={d.member_id} action={collectAction}>
              <div className="t"><Link href={`/members/${d.member_id}`}><b>{d.name}</b></Link><small>{d.code} · {d.phone}</small></div>
              <span className="due">{inr(Number(d.due))}</span>
              <input type="hidden" name="memberId" value={d.member_id} /><input type="hidden" name="amount" value={Number(d.due) / 100} />
              <input type="hidden" name="back" value="/payments" />
              <select name="mode" aria-label="Mode" style={{ width: "auto", minHeight: 36, padding: "4px 8px" }}>{PAY_MODES.map((m) => <option key={m} value={m}>{PAY_MODE_LABEL[m]}</option>)}</select>
              <button className="btn s" type="submit">Collect in full</button>
            </form>
          )) : <div className="empty">No dues. Nice.</div>}
        </div></div>
      </div>
      <h2>Payments</h2>
      {pays.length ? (
        <div className="tw"><table className="stack">
          <thead><tr><th>Date</th><th>Member</th><th>Invoice</th><th>Mode</th><th className="r">Amount</th></tr></thead>
          <tbody>{pays.map((p) => (
            <tr key={p.id}><td data-l="Date">{fmtDate(p.paid_on)}</td><td data-l="Member"><Link href={`/members/${p.member_id}`}>{p.member}</Link> <small className="sub">{p.code}</small></td>
              <td data-l="Invoice"><Link href={`/invoices/${p.invoice_id}`}>{p.number}</Link></td><td data-l="Mode">{PAY_MODE_LABEL[p.mode as PayMode]}{p.reference ? ` · ${p.reference}` : ""}</td><td data-l="Amount" className="r"><b>{inr(p.amount_paise)}</b></td></tr>
          ))}</tbody>
        </table></div>
      ) : <div className="empty">No payments in this period.</div>}
      <details className="panel" style={{ marginTop: 18 }}>
        <summary>GST register for this period ({reg.length} invoices), for your accountant</summary>
        <p className="sub">Copy this and paste it into Excel or Google Sheets. Totals: taxable {inr(sum("taxable_paise"), { decimals: true })}, CGST {inr(sum("cgst_paise"), { decimals: true })}, SGST {inr(sum("sgst_paise"), { decimals: true })}, IGST {inr(sum("igst_paise"), { decimals: true })}.</p>
        <textarea readOnly rows={8} value={csv} style={{ fontFamily: "monospace", fontSize: 13 }} aria-label="GST register as CSV" />
      </details>
    </>
  );
}
