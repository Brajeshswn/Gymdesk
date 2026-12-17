import { requireCtx } from "@/lib/auth";
import { listTemplates } from "@/lib/services/progress";
import { deleteTemplateAction, saveTemplateAction } from "@/app/actions";
import { Flash, type SP } from "@/components/ui";

export const metadata = { title: "Workout and diet templates" };

export default async function Training({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const ctx = await requireCtx("training.manage");
  const list = await listTemplates(ctx);
  return (
    <>
      <div className="top"><div><h1>Workout and diet templates</h1><div className="sub">Write a plan once, then give it to any member from their profile and adjust it for them</div></div></div>
      <Flash sp={sp} />
      <div className="grid2">
        {(["workout", "diet"] as const).map((k) => (
          <div className="panel" key={k}>
            <h2>{k === "workout" ? "Workout plans" : "Diet plans"}</h2>
            <div className="list">{list.filter((x) => x.kind === k).map((x) => (
              <details className="li" key={x.id} style={{ display: "block" }}>
                <summary style={{ cursor: "pointer" }}><b>{x.name}</b></summary>
                <form action={saveTemplateAction} style={{ marginTop: 10 }}>
                  <input type="hidden" name="id" value={x.id} /><input type="hidden" name="kind" value={k} />
                  <label>Name<input name="name" defaultValue={x.name} required /></label>
                  <label style={{ marginTop: 8 }}>Plan<textarea name="body" rows={8} defaultValue={x.body} required /></label>
                  <div className="act"><button className="btn s p" type="submit">Save</button></div>
                </form>
                <form action={deleteTemplateAction}><input type="hidden" name="id" value={x.id} /><button className="btn s" type="submit">Delete</button></form>
              </details>
            ))}</div>
            <h3 style={{ margin: "16px 0 6px" }}>New {k} plan</h3>
            <form action={saveTemplateAction}>
              <input type="hidden" name="kind" value={k} />
              <label>Name<input name="name" required placeholder={k === "workout" ? "Women's strength, 4 days" : "Jain veg, 1,800 kcal"} /></label>
              <label style={{ marginTop: 8 }}>Plan<textarea name="body" rows={6} required /></label>
              <div className="act"><button className="btn s p" type="submit">Add template</button></div>
            </form>
          </div>
        ))}
      </div>
    </>
  );
}
