import { requireCtx } from "@/lib/auth";
import { listBranches, listTrainers } from "@/lib/services/gym";
import { createClassAction } from "@/app/actions";
import { Flash, type SP } from "@/components/ui";

export const metadata = { title: "Add class" };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default async function NewClass({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const ctx = await requireCtx("classes.manage");
  const [branches, trainers] = await Promise.all([listBranches(ctx), listTrainers(ctx)]);
  return (
    <>
      <div className="top"><h1>Add class</h1></div>
      <Flash sp={sp} />
      <form action={createClassAction} className="panel" style={{ maxWidth: 820 }}>
        <div className="fg">
          <label>Class name<input name="name" required placeholder="Power Yoga" /></label>
          <label>Trainer<select name="trainerId"><option value="">No trainer</option>{trainers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          <label>Branch<select name="branchId" defaultValue={ctx.branchId ?? branches[0]?.id}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label>Starts at<input name="startTime" type="time" defaultValue="07:00" required /></label>
          <label>Minutes<input name="durationMin" type="number" min={15} defaultValue={60} /></label>
          <label>Capacity<input name="capacity" type="number" min={1} defaultValue={20} /></label>
        </div>
        <p className="sub" style={{ margin: "14px 0 6px" }}>Repeats every</p>
        <div className="seg">{DAYS.map((d, i) => <label key={d} className="row"><input type="checkbox" name="weekdays" value={i} defaultChecked={i > 0 && i < 6} />{d}</label>)}</div>
        <div className="act"><button className="btn p" type="submit">Add to schedule</button></div>
      </form>
    </>
  );
}
