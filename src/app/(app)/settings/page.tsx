import { requireCtx } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { inr } from "@/lib/money";
import { listPlans } from "@/lib/services/gym";
import { automationSettingsAction, changePasswordAction, savePlanAction, updateGymAction } from "@/app/actions";
import { morningReport, reportText, whatsappApiReady } from "@/lib/services/automation";
import { today } from "@/lib/dates";
import { Flash, type SP } from "@/components/ui";

export const metadata = { title: "Settings" };
const KIND = { gym: "Gym", pt: "Personal training", class_pack: "Class pack" } as const;

export default async function Settings({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const ctx = await requireCtx();
  const owner = can(ctx.role, "staff.manage");
  const plans = owner ? await listPlans(ctx) : [];
  const o = ctx.org;
  const preview = owner ? reportText(o, today(), await morningReport(o)) : "";
  return (
    <>
      <div className="top"><h1>{owner ? "Settings" : "My account"}</h1>{owner && <div className="r"><a className="btn" href="/settings/door">Door QR for check-in</a><a className="btn" href="/members/import">Import members</a></div>}</div>
      <Flash sp={sp} />
      <div className="grid2">
        {owner && (
          <form action={updateGymAction} className="panel">
            <h2>Gym details</h2>
            <div className="fg">
              <label>Gym name<input name="name" defaultValue={o.name} required /></label>
              <label>GSTIN<input name="gstin" defaultValue={o.gstin ?? ""} placeholder="27ABCDE1234F1Z5" maxLength={15} /></label>
              <label>Address on invoices<input name="address" defaultValue={o.address ?? ""} /></label>
              <label>UPI ID<input name="upiId" defaultValue={o.upiId ?? ""} placeholder="yourgym@okicici" /></label>
              <label>GST rate %<input name="gstRate" type="number" min={0} max={28} defaultValue={o.gstRate} /></label>
              <label>Remind this many days before a plan ends<input name="reminderDays" type="number" min={1} max={60} defaultValue={o.reminderDays} /></label>
            </div>
            <label className="row" style={{ marginTop: 12 }}><input type="checkbox" name="pricesIncludeGst" defaultChecked={o.pricesIncludeGst} />Plan prices include GST</label>
            <label style={{ marginTop: 12 }}>Renewal reminder message<textarea name="reminderTemplate" rows={3} defaultValue={o.reminderTemplate} /></label>
            <p className="note">Use {"{name}"}, {"{plan}"}, {"{gym}"}, {"{date}"} and {"{link}"} (the member's app link, where they pay by UPI). The GSTIN's first two digits set your state, so members from other states are billed IGST.</p>
            <div className="act"><button className="btn p" type="submit">Save</button></div>
          </form>
        )}
        {owner && (
          <form action={automationSettingsAction} className="panel" id="autopilot">
            <h2>WhatsApp autopilot</h2>
            <p className="note" style={{ marginTop: 0 }}>Runs every morning around 9 AM. Each member gets a reminder once per plan, never twice, and reminders stop as soon as they renew.
              {whatsappApiReady() ? " Messages go out automatically from the gym's WhatsApp Business number." : " Until a WhatsApp Business number is connected, messages wait in the WhatsApp page for the desk to send with one tap."}</p>
            <label className="row"><input type="checkbox" name="autoReminders" defaultChecked={o.autoReminders} />Remind members {o.reminderDays} days before their plan ends</label>
            <label className="row" style={{ marginTop: 8 }}><input type="checkbox" name="expiryNotice" defaultChecked={o.expiryNotice} />Message members whose plan has just ended and who haven't renewed</label>
            <label className="row" style={{ marginTop: 8 }}><input type="checkbox" name="dailyReport" defaultChecked={o.dailyReport} />Send me a morning report on WhatsApp</label>
            <div className="fg" style={{ marginTop: 12 }}>
              <label>Send the report to<input name="reportPhone" defaultValue={o.reportPhone ?? ""} placeholder="Owner's mobile, if not on your staff profile" /></label>
            </div>
            <label style={{ marginTop: 12 }}>Message when a plan has ended<textarea name="expiredTemplate" rows={3} defaultValue={o.expiredTemplate} /></label>
            <p className="note">The reminder before a plan ends uses the renewal message in Gym details.</p>
            <h3 style={{ margin: "14px 0 0" }}>Today's report would read</h3>
            <p className="bubble">{preview}</p>
            <div className="act"><button className="btn p" type="submit">Save</button></div>
          </form>
        )}
        {owner && (
          <div className="panel">
            <h2>Membership plans</h2>
            <div className="list">{plans.map((p) => (
              <details key={p.id} className="li" style={{ display: "block" }}>
                <summary style={{ display: "flex", justifyContent: "space-between", gap: 10, cursor: "pointer" }}>
                  <span><b>{p.name}</b>{!p.active && <span className="sub"> · hidden</span>}<small className="sub" style={{ display: "block" }}>{p.durationDays} days · {KIND[p.kind]}</small></span><b>{inr(p.pricePaise)}</b>
                </summary>
                <PlanForm p={{ ...p, price: p.pricePaise / 100 }} />
              </details>
            ))}</div>
            <h3 style={{ margin: "18px 0 8px" }}>New plan</h3>
            <PlanForm />
          </div>
        )}
        <form action={changePasswordAction} className="panel">
          <h2>Change your password</h2>
          <div className="fg">
            <label>Current password<input name="current" type="password" required autoComplete="current-password" /></label>
            <label>New password<input name="next" type="password" minLength={8} required autoComplete="new-password" /></label>
          </div>
          <div className="act"><button className="btn" type="submit">Change password</button></div>
        </form>
      </div>
    </>
  );
}

function PlanForm({ p }: { p?: { id: string; name: string; kind: keyof typeof KIND; durationDays: number; price: number; sessions: number | null; active: boolean } }) {
  return (
    <form action={savePlanAction} style={{ marginTop: 10 }}>
      {p && <input type="hidden" name="id" value={p.id} />}
      <div className="fg">
        <label>Name<input name="name" required defaultValue={p?.name} placeholder="Student monthly" /></label>
        <label>Type<select name="kind" defaultValue={p?.kind ?? "gym"}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Days<input name="durationDays" type="number" min={1} required defaultValue={p?.durationDays ?? 30} /></label>
        <label>Price (₹)<input name="price" type="number" min={0} step="1" required defaultValue={p?.price ?? ""} /></label>
        <label>Sessions, for PT and packs<input name="sessions" type="number" min={1} defaultValue={p?.sessions ?? ""} /></label>
        {p && <label>Shown at the desk<select name="active" defaultValue={p.active ? "on" : "off"}><option value="on">Yes</option><option value="off">No, hide it</option></select></label>}
      </div>
      <div className="act"><button className="btn s" type="submit">{p ? "Save plan" : "Add plan"}</button></div>
    </form>
  );
}
