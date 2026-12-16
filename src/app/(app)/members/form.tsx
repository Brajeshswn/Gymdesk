import { schema } from "@/db";

type M = Partial<typeof schema.members.$inferSelect>;

/** Personal details shared by the add and edit forms. */
export function MemberFields({ m, branches, trainers, defaultBranch }: { m?: M; branches: { id: string; name: string }[]; trainers: { id: string; name: string }[]; defaultBranch?: string | null }) {
  return (
    <div className="fg">
      <label>Full name<input name="name" required defaultValue={m?.name ?? ""} autoComplete="off" /></label>
      <label>Mobile<input name="phone" required inputMode="tel" defaultValue={m?.phone ?? ""} /></label>
      <label>Email<input name="email" type="email" defaultValue={m?.email ?? ""} /></label>
      <label>Gender<select name="gender" defaultValue={m?.gender ?? ""}><option value="">Prefer not to say</option><option value="F">Female</option><option value="M">Male</option><option value="O">Other</option></select></label>
      <label>Date of birth<input name="dob" type="date" defaultValue={m?.dob ?? ""} /></label>
      <label>Goal<select name="goal" defaultValue={m?.goal ?? "General fitness"}>{["General fitness", "Weight loss", "Muscle gain", "Strength", "Flexibility", "Sports conditioning", "Rehab"].map((g) => <option key={g}>{g}</option>)}</select></label>
      <label>Branch<select name="branchId" defaultValue={m?.branchId ?? defaultBranch ?? branches[0]?.id}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label>Personal trainer<select name="trainerId" defaultValue={m?.trainerId ?? ""}><option value="">None</option>{trainers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      <label>State code, if from another state<input name="stateCode" inputMode="numeric" maxLength={2} placeholder="e.g. 29" defaultValue={m?.stateCode ?? ""} /></label>
      <label>Notes<input name="notes" defaultValue={m?.notes ?? ""} placeholder="Injuries, preferred batch" /></label>
    </div>
  );
}

export function PayFields() {
  return (
    <>
      <label>Payment mode<select name="mode" defaultValue="upi"><option value="upi">UPI</option><option value="cash">Cash</option><option value="card">Card</option><option value="bank_transfer">Bank transfer</option></select></label>
      <label>UPI or card reference<input name="reference" placeholder="Optional" /></label>
    </>
  );
}
