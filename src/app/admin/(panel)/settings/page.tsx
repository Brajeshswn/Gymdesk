import { getPlatform } from "@/lib/services/platform";
import { addAdminAction, platformSettingsAction } from "../../actions";
import { Flash, type SP } from "@/components/ui";

export const metadata = { title: "Admin settings" };

export default async function AdminSettings({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const p = await getPlatform();
  return (
    <>
      <div className="top"><h1>Settings</h1></div>
      <Flash sp={sp} />
      <div className="grid2">
        <form action={platformSettingsAction} className="panel">
          <h2>Your company</h2>
          <div className="fg">
            <label>Product name<input name="name" defaultValue={p.name} /></label>
            <label>GSTIN, for invoices to gyms<input name="gstin" defaultValue={p.gstin ?? ""} maxLength={15} /></label>
            <label>Address<input name="address" defaultValue={p.address ?? ""} /></label>
            <label>Support phone<input name="supportPhone" defaultValue={p.supportPhone ?? ""} /></label>
            <label>Support email<input name="supportEmail" type="email" defaultValue={p.supportEmail ?? ""} /></label>
            <label>Free trial days for new gyms<input name="trialDays" type="number" min={0} max={90} defaultValue={p.trialDays} /></label>
            <label>Days of grace after a missed payment<input name="graceDays" type="number" min={0} max={60} defaultValue={p.graceDays} /></label>
          </div>
          <p className="note">After the grace days, an unpaid gym is locked until it pays. Its data is kept.</p>
          <div className="act"><button className="btn p" type="submit">Save</button></div>
        </form>
        <form action={addAdminAction} className="panel">
          <h2>Add a Super Admin</h2>
          <div className="fg">
            <label>Name<input name="name" required /></label>
            <label>Email<input name="email" type="email" required /></label>
            <label>Password<input name="password" type="password" minLength={10} required autoComplete="new-password" /></label>
          </div>
          <p className="note">Super Admins can see and change every gym. Add only people you trust.</p>
          <div className="act"><button className="btn" type="submit">Add Super Admin</button></div>
        </form>
      </div>
    </>
  );
}
