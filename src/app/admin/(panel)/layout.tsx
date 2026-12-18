import { requireAdmin } from "@/lib/admin-auth";
import { MobileNav, NavLinks, type NavItem } from "@/components/client";
import { Icon } from "@/components/icons";
import { initials } from "@/components/ui";
import { BRAND } from "@/lib/brand";
import { adminLogoutAction } from "../actions";

const ITEMS: NavItem[] = [
  { href: "/admin/overview", label: "Overview", icon: "home" },
  { href: "/admin/gyms", label: "Gyms", icon: "building" },
  { href: "/admin/plans", label: "Subscription plans", icon: "layers", short: "Plans" },
  { href: "/admin/billing", label: "Billing", icon: "receipt" },
  { href: "/admin/settings", label: "Settings", icon: "settings" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  const logout = <form action={adminLogoutAction}><button type="submit" className="out"><Icon name="logout" size={18} />Log out</button></form>;
  return (
    <div className="app adm">
      <aside className="side" aria-label="Super Admin">
        <a className="brand" href="/admin"><i />{BRAND}</a>
        <div className="gymcard"><b>Super Admin</b><small>All gyms on the platform</small></div>
        <nav aria-label="Sections"><NavLinks items={ITEMS} /></nav>
        <div className="who">
          <span className="av s">{initials(admin.name)}</span>
          <span className="wn"><b>{admin.name}</b><small>Super Admin</small></span>
          {logout}
        </div>
      </aside>
      <header className="mtop">
        <a className="brand" href="/admin"><i /><span><b>Super Admin</b><small>{BRAND}</small></span></a>
      </header>
      <main>{children}</main>
      <MobileNav tabs={ITEMS.slice(0, 3)} groups={[{ items: ITEMS }]} footer={<div className="sheetfoot"><span><b>{admin.name}</b><small>Super Admin</small></span>{logout}</div>} />
    </div>
  );
}
