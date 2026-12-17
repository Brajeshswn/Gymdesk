"use client";
import { useActionState, useState } from "react";
import { previewImportAction, commitImportAction, type PreviewState } from "@/app/import-actions";

const inr = (p: number) => "₹" + (p / 100).toLocaleString("en-IN");
const fd = (s: string | null) => (s ? new Date(s + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");

export function ImportForm() {
  const [csv, setCsv] = useState("");
  const [state, preview, checking] = useActionState<PreviewState, FormData>(previewImportAction, null);
  const [show, setShow] = useState<"all" | "bad">("all");
  const onFile = async (f: File | undefined) => { if (f) setCsv(await f.text()); };
  const rows = state?.ok ? state.rows.filter((r) => show === "all" || r.error) : [];
  return (
    <div className="panel">
      <form action={preview}>
        <h2>Your sheet</h2>
        <label>Choose a CSV file<input type="file" accept=".csv,.txt,text/csv" onChange={(e) => onFile(e.target.files?.[0])} /></label>
        <label style={{ marginTop: 12 }}>Or paste it here
          <textarea name="csv" rows={8} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={"Name,Mobile,Plan,Start date,End date,Dues\nRahul Sharma,98765 43210,Monthly,01-12-2026,30-12-2026,500"} style={{ fontFamily: "ui-monospace, monospace", fontSize: 13 }} />
        </label>
        <div className="act"><button className="btn p" type="submit" disabled={!csv.trim() || checking}>{checking ? "Checking…" : "Check sheet"}</button></div>
      </form>
      {state && !state.ok && <div className="flash err" role="alert" style={{ marginTop: 14 }}>{state.error}</div>}
      {state?.ok && (
        <div style={{ marginTop: 18 }}>
          <div className="kpis" style={{ marginBottom: 12 }}>
            <div className="kpi"><span>Ready to import</span><div className="num">{state.good}</div></div>
            <div className={"kpi " + (state.bad ? "x" : "")}><span>Need fixing</span><div className="num">{state.bad}</div></div>
            <div className="kpi"><span>With a current plan</span><div className="num">{state.activeAfter}</div></div>
          </div>
          {state.room != null && state.activeAfter > state.room && <div className="flash err">Your {state.plan} plan has room for {state.room} more active members. Upgrade it or import fewer.</div>}
          <div className="seg" style={{ marginBottom: 10 }}>
            <button type="button" className={"btn s " + (show === "all" ? "p" : "")} onClick={() => setShow("all")}>All rows</button>
            <button type="button" className={"btn s " + (show === "bad" ? "p" : "")} onClick={() => setShow("bad")}>Only problems</button>
          </div>
          <div className="tw" style={{ maxHeight: 420, overflow: "auto" }}><table>
            <thead><tr><th>Row</th><th>Member</th><th>Plan</th><th>Dues</th><th>Check</th></tr></thead>
            <tbody>{rows.slice(0, 300).map((r) => (
              <tr key={r.line}>
                <td>{r.line}</td>
                <td><b>{r.name || "—"}</b><br /><small className="sub">{r.phone}{r.code ? " · " + r.code : ""}</small></td>
                <td>{r.planName ?? <span className="sub">No plan</span>}{r.end && <><br /><small className="sub">{fd(r.start)} to {fd(r.end)}</small></>}</td>
                <td>{r.duesPaise ? inr(r.duesPaise) : ""}</td>
                <td>{r.error ? <span className="od">{r.error}</span> : <span className="chip active">OK</span>}{r.warning && <><br /><small className="sub">{r.warning}</small></>}</td>
              </tr>
            ))}</tbody>
          </table></div>
          {rows.length > 300 && <p className="note">Showing the first 300 rows.</p>}
          {state.good > 0 && (
            <form action={commitImportAction} className="act">
              <input type="hidden" name="csv" value={csv} />
              <button className="btn p" type="submit">Import {state.good} member{state.good === 1 ? "" : "s"}</button>
              {state.bad > 0 && <span className="sub">{state.bad} row{state.bad === 1 ? "" : "s"} with problems will be left out.</span>}
            </form>
          )}
        </div>
      )}
    </div>
  );
}
