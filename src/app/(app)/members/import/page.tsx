import Link from "next/link";
import { requireCtx } from "@/lib/auth";
import { listPlans } from "@/lib/services/gym";
import { IMPORT_COLUMNS, IMPORT_MAX_ROWS } from "@/lib/services/importer";
import { Flash, type SP } from "@/components/ui";
import { ImportForm } from "./form";

export const metadata = { title: "Import members" };

export default async function ImportMembers({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const ctx = await requireCtx("staff.manage");
  const plans = await listPlans(ctx, true);
  return (
    <>
      <div className="top"><div><h1>Import members</h1><div className="sub">Bring your register, Excel sheet or old software across in one go</div></div><Link className="btn" href="/members">Back to members</Link></div>
      <Flash sp={sp} />
      <div className="grid2" style={{ gridTemplateColumns: "minmax(0,1.6fr) minmax(0,1fr)" }}>
        <ImportForm />
        <div className="panel">
          <h2>How it works</h2>
          <ol className="steps">
            <li>In Excel or Google Sheets, put one member per row with a header row on top. <a href="/members/import/template">Download a sample sheet</a>.</li>
            <li>Save it as <b>CSV</b> (File, Save as, CSV) and choose it here, or copy the cells and paste them.</li>
            <li>Check the preview. Rows with a problem are marked and left out; fix them and import again later.</li>
          </ol>
          <h3 style={{ margin: "16px 0 6px" }}>Columns</h3>
          <p className="note" style={{ marginTop: 0 }}><b>Name</b> and <b>Mobile</b> are needed. The rest are optional: {IMPORT_COLUMNS.slice(2).join(", ")}. Common names like Phone, Expiry or Balance work too.</p>
          <p className="note">Plan must match one of your plans: {plans.map((p) => p.name).join(", ")}. Dates can be 17-12-2026, 17/12/26 or 17 Dec 2026. With only a start date, the end is worked out from the plan.</p>
          <p className="note">Current plans come across as they are, with no new invoice. Dues come across as an opening balance you can collect as usual. Up to {IMPORT_MAX_ROWS.toLocaleString("en-IN")} members at a time.</p>
        </div>
      </div>
    </>
  );
}
