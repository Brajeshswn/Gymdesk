import { requireAdmin } from "@/lib/admin-auth";
import { NavLinks } from "@/components/client";
import { adminLogoutAction } from "../actions";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  return (
    <div className="app">
      <nav className="side adm" aria-label="Super Admin">
        <a className="brand" href="/admin"><i style={{ background: "#fff" }} />Gym Desk Admin</a>
        <NavLinks items={[
          { href: "/admin/overview", label: "Overview" },
          { href: "/admin/gyms", label: "Gyms" },
          { href: "/admin/plans", label: "Subscription plans" },
          { href: "/admin/billing", label: "Billing" },
          { href: "/admin/settings", label: "Settings" },
        ]} />
        <div className="who">
          <span><b>{admin.name}</b><br />Super Admin</span>
          <form action={adminLogoutAction}><button type="submit">Log out</button></form>
        </div>
      </nav>
      <main>{children}</main>
    </div>
  );
}
