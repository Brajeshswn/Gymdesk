import { requireCtx } from "@/lib/auth";
import { PERMISSIONS, ROLE_LABEL, type Role } from "@/lib/permissions";
import { listBranches, listStaff } from "@/lib/services/gym";
import { addStaffAction, staffActiveAction } from "@/app/actions";
import { Flash, type SP } from "@/components/ui";

export const metadata = { title: "Staff and roles" };
const ROLES: Role[] = ["owner", "manager", "front_desk", "trainer"];

export default async function Staff({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const ctx = await requireCtx("staff.manage");
  const [staff, branches] = await Promise.all([listStaff(ctx), listBranches(ctx)]);
  return (
    <>
      <div className="top"><h1>Staff and roles</h1></div>
      <Flash sp={sp} />
      <div className="tw" style={{ marginBottom: 18 }}><table className="stack">
        <thead><tr><th>Name</th><th>Role</th><th>Branch</th><th>Clients and classes</th><th></th></tr></thead>
        <tbody>{staff.map((u) => (
          <tr key={u.id} style={u.active ? undefined : { opacity: 0.55 }}>
            <td data-l="Name"><b>{u.name}</b><br /><small className="sub">{u.email}{u.phone ? ` · ${u.phone}` : ""}{u.speciality ? ` · ${u.speciality}` : ""}</small></td>
            <td data-l="Role">{ROLE_LABEL[u.role]}</td>
            <td data-l="Branch">{u.branch ?? "All branches"}</td>
            <td data-l="Clients">{u.role === "trainer" ? `${u.pt_clients} PT clients, ${u.weekly_classes} classes a week` : "—"}</td>
            <td>{u.id !== ctx.userId && <form action={staffActiveAction}><input type="hidden" name="userId" value={u.id} /><input type="hidden" name="active" value={u.active ? "0" : "1"} /><button className={"btn s" + (u.active ? " d" : "")} type="submit">{u.active ? "Deactivate" : "Reactivate"}</button></form>}</td>
          </tr>
        ))}</tbody>
      </table></div>
      <div className="grid2">
        <form action={addStaffAction} className="panel">
          <h2>Add a staff member</h2>
          <div className="fg">
            <label>Name<input name="name" required /></label>
            <label>Email for login<input name="email" type="email" required /></label>
            <label>Temporary password<input name="password" type="text" minLength={8} required autoComplete="off" /></label>
            <label>Mobile<input name="phone" inputMode="tel" /></label>
            <label>Role<select name="role" defaultValue="front_desk">{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></label>
            <label>Branch<select name="branchId"><option value="">All branches</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
            <label>Speciality, for trainers<input name="speciality" placeholder="Strength, yoga" /></label>
          </div>
          <p className="note">Front desk and trainers only see their own branch. Ask them to change the password after their first login.</p>
          <div className="act"><button className="btn p" type="submit">Add staff member</button></div>
        </form>
        <div><h2>What each role can do</h2>
          <div className="tw"><table className="perm">
            <thead><tr><th>Permission</th>{ROLES.map((r) => <th key={r}>{ROLE_LABEL[r]}</th>)}</tr></thead>
            <tbody>{Object.entries(PERMISSIONS).map(([k, p]) => (
              <tr key={k}><td>{p.label}</td>{ROLES.map((r) => { const y = (p.roles as readonly Role[]).includes(r); return <td key={r} className={y ? "yes" : "no"}>{y ? "Yes" : "No"}</td>; })}</tr>
            ))}</tbody>
          </table></div>
          <p className="note">Payments, discounts, freezes and staff changes are written to an audit log with who did them.</p>
        </div>
      </div>
    </>
  );
}
