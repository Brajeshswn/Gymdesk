import { requireCtx } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { listBranches } from "@/lib/services/gym";
import { ROLE_LABEL } from "@/lib/permissions";
import { logoutAction, switchBranchAction } from "@/app/actions";
import { AutoSubmitSelect, NavLinks } from "@/components/client";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireCtx();
  const branches = await listBranches(ctx);
  const roaming = ctx.role === "owner" || ctx.role === "manager" || !ctx.homeBranchId;
  const items = [
    { href: "/dashboard", label: "Dashboard" },
    { href: "/members", label: "Members" },
    { href: "/checkin", label: "Check-in" },
    ...(can(ctx.role, "payments.collect") ? [{ href: "/payments", label: "Payments and GST" }] : []),
    { href: "/classes", label: "Classes" },
    ...(can(ctx.role, "leads.manage") ? [{ href: "/leads", label: "Leads" }] : []),
    ...(can(ctx.role, "reports.view") ? [{ href: "/reports", label: "Reports" }] : []),
    ...(can(ctx.role, "staff.manage") ? [{ href: "/staff", label: "Staff and roles" }, { href: "/settings", label: "Settings" }] : [{ href: "/settings", label: "My account" }]),
  ];
  return (
    <div className="app">
      <nav className="side" aria-label="Main">
        <a className="brand" href="/dashboard"><i />Gym Desk</a>
        <NavLinks items={items} />
        <div className="who">
          <span><b>{ctx.name}</b><br />{ROLE_LABEL[ctx.role]} · {ctx.org.name}</span>
          <form action={logoutAction}><button type="submit">Log out</button></form>
        </div>
      </nav>
      <main>
        {branches.length > 1 && (
          <form action={switchBranchAction} className="noprint" style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
            <AutoSubmitSelect name="branch" defaultValue={ctx.branchId ?? "all"} aria-label="Branch" disabled={!roaming} style={{ width: "auto" }}>
              {roaming && <option value="all">All branches</option>}
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </AutoSubmitSelect>
          </form>
        )}
        {children}
      </main>
    </div>
  );
}
