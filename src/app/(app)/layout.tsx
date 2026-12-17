import { requireCtx } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { ROLE_LABEL } from "@/lib/permissions";
import { logoutAction } from "@/app/actions";
import { NavLinks } from "@/components/client";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireCtx();
  const items = [
    { href: "/dashboard", label: "Dashboard" },
    { href: "/members", label: "Members" },
    { href: "/checkin", label: "Check-in" },
    ...(can(ctx.role, "payments.collect") ? [{ href: "/whatsapp", label: "WhatsApp autopilot" }] : []),
    ...(can(ctx.role, "payments.collect") ? [{ href: "/payments", label: "Payments and GST" }] : []),
    { href: "/classes", label: "Classes" },
    ...(can(ctx.role, "training.manage") ? [{ href: "/training", label: "Workouts and diet" }] : []),
    ...(can(ctx.role, "leads.manage") ? [{ href: "/leads", label: "Leads" }] : []),
    ...(can(ctx.role, "reports.view") ? [{ href: "/reports", label: "Reports" }] : []),
    ...(can(ctx.role, "expenses.manage") ? [{ href: "/expenses", label: "Expenses and profit" }] : []),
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
        {ctx.supportBy && (
          <div className="flash sup noprint">
            <span>Support view: {ctx.supportBy} is inside {ctx.org.name} as its owner. Everything done here is logged.</span>
            <form action={logoutAction}><button className="btn s" type="submit">End support session</button></form>
          </div>
        )}
        {ctx.subscription.notice && <div className="flash warn noprint">{ctx.subscription.notice}</div>}
        {children}
      </main>
    </div>
  );
}
