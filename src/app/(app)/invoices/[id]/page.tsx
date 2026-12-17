import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/lib/auth";
import { inr } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { PAY_MODE_LABEL } from "@/lib/services/core";
import { invoiceDetail } from "@/lib/services/reports";
import { whatsappLink } from "@/lib/services/members";
import { PrintButton } from "@/components/client";
import { qrSvg, upiLink } from "@/lib/services/portal";
import { baseUrl } from "@/lib/url";

export const metadata = { title: "Invoice" };

export default async function Invoice({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireCtx("payments.collect");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = await invoiceDetail(ctx, id);
  if (!d) notFound();
  const { inv, member: m, pays, paid } = d;
  const o = ctx.org;
  const half = o.gstRate / 2;
  const rp = (p: number) => inr(p, { decimals: true });
  const bal = inv.totalPaise - paid;
  const upi = bal > 0 ? upiLink(o, bal, inv.number) : null;
  const qr = upi ? await qrSvg(upi, 150) : null;
  const appLink = `${await baseUrl()}/m/${m.portalToken}`;
  const text = `${o.name}\n${inv.kind === "opening" ? "Opening balance" : "Tax invoice"} ${inv.number}, ${fmtDate(inv.issuedOn)}\n${inv.description}\nTotal ${rp(inv.totalPaise)}, paid ${rp(paid)}${inv.totalPaise > paid ? `, due ${rp(inv.totalPaise - paid)}\nPay by UPI: ${appLink}#pay` : ""}`;
  return (
    <>
      <div className="top noprint"><Link href={`/members/${m.id}`} className="btn">Back to {m.name}</Link>
        <div className="r"><a className="btn" target="_blank" rel="noopener" href={whatsappLink(m.phone, text)}>Send on WhatsApp</a><PrintButton /></div></div>
      <div className="inv">
        <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
          <div><h2 style={{ marginBottom: 4 }}>{o.name}</h2><div className="sub">{o.address}{o.address && <br />}{o.gstin ? `GSTIN ${o.gstin}` : "GSTIN not set: add it in Settings"}</div></div>
          <div style={{ textAlign: "right" }}><h3>{inv.kind === "opening" ? "Opening balance" : "Tax invoice"}</h3><b>{inv.number}</b><div className="sub">{fmtDate(inv.issuedOn)}</div></div>
        </div>
        <p style={{ margin: "20px 0" }}><small className="sub">Billed to</small><br /><b>{m.name}</b> · {m.code} · {m.phone}{m.stateCode ? ` · State ${m.stateCode}` : ""}</p>
        <div className="tw"><table>
          <thead><tr><th>Description</th><th>SAC</th><th className="r">Amount</th></tr></thead>
          <tbody>
            <tr><td>{inv.description}</td><td>{inv.sac}</td><td className="r">{rp(inv.taxablePaise)}</td></tr>
            {inv.kind === "opening" ? null : inv.igstPaise > 0 ? <tr><td>IGST {o.gstRate}%</td><td /><td className="r">{rp(inv.igstPaise)}</td></tr> : <>
              <tr><td>CGST {half}%</td><td /><td className="r">{rp(inv.cgstPaise)}</td></tr>
              <tr><td>SGST {half}%</td><td /><td className="r">{rp(inv.sgstPaise)}</td></tr></>}
            <tr><td><b>Total</b></td><td /><td className="r"><b>{rp(inv.totalPaise)}</b></td></tr>
            {pays.map((p) => <tr key={p.id}><td>Paid {fmtDate(p.paidOn)} by {PAY_MODE_LABEL[p.mode]}{p.reference ? ` (${p.reference})` : ""}</td><td /><td className="r">−{rp(p.amountPaise)}</td></tr>)}
            <tr><td><b>Balance due</b></td><td /><td className="r"><b>{rp(inv.totalPaise - paid)}</b></td></tr>
          </tbody>
        </table></div>
        {qr && (
          <div className="payqr"><div dangerouslySetInnerHTML={{ __html: qr }} /><div><b>Scan to pay {rp(bal)} by UPI</b><p className="sub">Any UPI app: GPay, PhonePe, Paytm, BHIM. Paid to {o.upiId}.</p></div></div>
        )}
        <p className="note">This is a computer-generated invoice.</p>
      </div>
    </>
  );
}
