import Link from "next/link";
import { notFound } from "next/navigation";
import { inr } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { saasInvoice } from "@/lib/services/platform";
import { PrintButton } from "@/components/client";

export const metadata = { title: "Invoice" };

export default async function SaasInvoice({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = await saasInvoice(id);
  if (!d) notFound();
  const { inv, org, platform: p } = d;
  const rp = (x: number) => inr(x, { decimals: true });
  return (
    <>
      <div className="top noprint"><Link className="btn" href={`/admin/gyms/${org.id}`}>Back to {org.name}</Link><PrintButton /></div>
      <div className="inv">
        <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
          <div><h2 style={{ marginBottom: 4 }}>{p.name}</h2><div className="sub">{p.address}{p.address && <br />}{p.gstin ? `GSTIN ${p.gstin}` : "GSTIN not set: add it in Admin settings"}</div></div>
          <div style={{ textAlign: "right" }}><h3>Tax invoice</h3><b>{inv.number}</b><div className="sub">{fmtDate(inv.issuedOn)}</div></div>
        </div>
        <p style={{ margin: "20px 0" }}><small className="sub">Billed to</small><br /><b>{org.name}</b>{org.address ? `, ${org.address}` : ""}{org.gstin ? <><br />GSTIN {org.gstin}</> : null}</p>
        <div className="tw"><table>
          <thead><tr><th>Description</th><th>SAC</th><th className="r">Amount</th></tr></thead>
          <tbody>
            <tr><td>{inv.description}</td><td>998314</td><td className="r">{rp(inv.taxablePaise)}</td></tr>
            {inv.igstPaise > 0 ? <tr><td>IGST 18%</td><td /><td className="r">{rp(inv.igstPaise)}</td></tr> : <>
              <tr><td>CGST 9%</td><td /><td className="r">{rp(inv.cgstPaise)}</td></tr><tr><td>SGST 9%</td><td /><td className="r">{rp(inv.sgstPaise)}</td></tr></>}
            <tr><td><b>Total paid</b> by {inv.mode}{inv.reference ? ` (${inv.reference})` : ""}</td><td /><td className="r"><b>{rp(inv.totalPaise)}</b></td></tr>
          </tbody>
        </table></div>
        <p className="note">This is a computer-generated invoice.</p>
      </div>
    </>
  );
}
