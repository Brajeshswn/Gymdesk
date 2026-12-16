import { requireCtx } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { inr } from "@/lib/money";
import { today } from "@/lib/dates";
import { listBranches, listPlans, listTrainers } from "@/lib/services/gym";
import { getLead } from "@/lib/services/leads";
import { createMemberAction } from "@/app/actions";
import { PlanAmount } from "@/components/client";
import { Flash, type SP } from "@/components/ui";
import { MemberFields, PayFields } from "../form";

export const metadata = { title: "Add member" };

export default async function NewMember({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const ctx = await requireCtx("members.edit");
  const [branches, plans, trainers, lead] = await Promise.all([
    listBranches(ctx), listPlans(ctx, true), listTrainers(ctx), sp.lead ? getLead(ctx, sp.lead) : null,
  ]);
  return (
    <>
      <div className="top"><h1>Add member</h1></div>
      <Flash sp={sp} />
      <form action={createMemberAction} className="panel" style={{ maxWidth: 980 }}>
        {lead && <input type="hidden" name="leadId" value={lead.id} />}
        <h2>Details</h2>
        <MemberFields m={lead ? { name: lead.name, phone: lead.phone, branchId: lead.branchId } : undefined} branches={branches} trainers={trainers} defaultBranch={ctx.branchId} />
        <h2 style={{ marginTop: 22 }}>Membership and payment</h2>
        <div className="fg">
          <PlanAmount plans={plans.map((p) => ({ id: p.id, label: `${p.name} · ${inr(p.pricePaise)}`, price: p.pricePaise / 100 }))} defaultPlan={lead?.interestPlanId ?? undefined} allowDiscount={can(ctx.role, "payments.discount")} />
          <label>Starts on<input name="startDate" type="date" defaultValue={today()} /></label>
          <PayFields />
        </div>
        <p className="note">Prices {ctx.org.pricesIncludeGst ? "include" : "exclude"} {ctx.org.gstRate}% GST. A tax invoice is created; anything not paid now is kept as dues.</p>
        <div className="act"><button className="btn p" type="submit">Save member and create invoice</button></div>
      </form>
    </>
  );
}
