import { inr } from "@/lib/money";
import { getPlatform, ensureSaasPlans } from "@/lib/services/platform";
import { onboardGymAction } from "../../../actions";
import { Flash, type SP } from "@/components/ui";

export const metadata = { title: "Onboard a gym" };

export default async function NewGym({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const [plans, p] = await Promise.all([ensureSaasPlans(), getPlatform()]);
  return (
    <>
      <div className="top"><h1>Onboard a gym</h1></div>
      <Flash sp={sp} />
      <form action={onboardGymAction} className="panel" style={{ maxWidth: 880 }}>
        <div className="fg">
          <label>Gym name<input name="gymName" required /></label>
          <label>City<input name="city" /></label>
          <label>Owner name<input name="ownerName" required /></label>
          <label>Owner mobile<input name="phone" inputMode="tel" /></label>
          <label>Owner login email<input name="email" type="email" required /></label>
          <label>Temporary password<input name="password" required minLength={8} autoComplete="off" /></label>
          <label>Plan<select name="planId" defaultValue={plans.find((x) => x.isDefault)?.id}>{plans.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name} · {inr(x.monthPaise)}/month</option>)}</select></label>
          <label>Free trial days<input name="trialDays" type="number" min={0} max={90} defaultValue={p.trialDays} /></label>
        </div>
        <p className="note">The gym gets its own private data and starter membership plans. Share the login with the owner and ask them to change the password.</p>
        <div className="act"><button className="btn p" type="submit">Create gym</button></div>
      </form>
    </>
  );
}
