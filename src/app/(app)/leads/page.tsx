import Link from "next/link";
import { requireCtx } from "@/lib/auth";
import { fmtDate, addDays, today } from "@/lib/dates";
import { listBranches, listPlans } from "@/lib/services/gym";
import { listLeads, SOURCES, STAGES, STAGE_LABEL } from "@/lib/services/leads";
import { createLeadAction, leadStageAction } from "@/app/actions";
import { Flash, type SP } from "@/components/ui";

export const metadata = { title: "Leads" };

export default async function Leads({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const ctx = await requireCtx("leads.manage");
  const [leads, plans, branches] = await Promise.all([listLeads(ctx), listPlans(ctx, true), listBranches(ctx)]);
  const t = today();
  const won = leads.filter((l) => l.stage === "won").length, lost = leads.filter((l) => l.stage === "lost").length;
  const Move = ({ id, stage, label, d }: { id: string; stage: string; label: string; d?: boolean }) => (
    <form action={leadStageAction}><input type="hidden" name="leadId" value={id} /><input type="hidden" name="stage" value={stage} /><button className={"btn s" + (d ? " d" : "")} type="submit">{label}</button></form>
  );
  return (
    <>
      <div className="top"><div><h1>Leads</h1><div className="sub">{won + lost ? Math.round((won / (won + lost)) * 100) : 0}% of closed enquiries joined in the last 60 days</div></div></div>
      <Flash sp={sp} />
      <details className="panel" style={{ marginBottom: 16 }} open={leads.length === 0}>
        <summary>Add an enquiry</summary>
        <form action={createLeadAction} style={{ marginTop: 14 }}>
          <div className="fg">
            <label>Name<input name="name" required /></label>
            <label>Mobile<input name="phone" required inputMode="tel" /></label>
            <label>Source<select name="source">{SOURCES.map((s) => <option key={s}>{s}</option>)}</select></label>
            <label>Interested in<select name="interestPlanId"><option value="">Not sure</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Follow up on<input name="followUpOn" type="date" defaultValue={addDays(t, 1)} /></label>
            <label>Branch<select name="branchId" defaultValue={ctx.branchId ?? branches[0]?.id}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          </div>
          <label style={{ marginTop: 12 }}>Notes<input name="notes" placeholder="Wants an evening batch" /></label>
          <div className="act"><button className="btn p" type="submit">Save enquiry</button></div>
        </form>
      </details>
      <div className="kan">
        {STAGES.map((s, si) => {
          const col = leads.filter((l) => l.stage === s);
          return (
            <div className="col" key={s}><h3>{STAGE_LABEL[s]}<span className="sub">{col.length}</span></h3>
              {col.map((l) => (
                <div className="lc" key={l.id}>
                  <b>{l.name}</b><small>{l.phone} · {l.source}{l.plan ? ` · wants ${l.plan}` : ""}</small>
                  {l.notes && <small>{l.notes}</small>}
                  {si < 3 && l.follow_up_on && <small className={l.follow_up_on < t ? "od" : ""}>Follow up {l.follow_up_on < t ? "overdue, " : ""}{fmtDate(l.follow_up_on, false)}</small>}
                  {si < 3 && (
                    <div className="act">
                      {si === 0 && <Move id={l.id} stage="contacted" label="Contacted" />}
                      {si < 2 && <Move id={l.id} stage="trial" label="Trial booked" />}
                      <Link className="btn s p" href={`/members/new?lead=${l.id}`}>Join</Link>
                      <Move id={l.id} stage="lost" label="Lost" d />
                    </div>
                  )}
                  {l.converted_member_id && <Link className="btn s" style={{ marginTop: 8 }} href={`/members/${l.converted_member_id}`}>Open member</Link>}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </>
  );
}
