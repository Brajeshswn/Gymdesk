import { requireCtx } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { ROLE_LABEL } from "@/lib/permissions";
import { logoutAction } from "@/app/actions";
import { MobileNav, NavLinks, type NavGroup, type NavItem } from "@/components/client";
import { Icon } from "@/components/icons";
import { initials } from "@/components/ui";
import { BRAND } from "@/lib/brand";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireCtx();
  const money = can(ctx.role, "payments.collect");
  const it = (href: string, label: string, icon: string, short?: string): NavItem => ({ href, label, icon, short });
  const groups: NavGroup[] = [
    { items: [it("/dashboard", "Dashboard", "home", "Home"), it("/checkin", "Check-in", "scan"), it("/members", "Members", "users"), it("/classes", "Classes", "calendar")] },
    { label: "Money", items: [
      ...(money ? [it("/payments", "Payments and GST", "rupee", "Payments")] : []),
      ...(can(ctx.role, "expenses.manage") ? [it("/expenses", "Expenses and profit", "wallet")] : []),
      ...(can(ctx.role, "reports.view") ? [it("/reports", "Reports", "chart")] : []),
    ] },
    { label: "Grow", items: [
      ...(can(ctx.role, "leads.manage") ? [it("/leads", "Leads", "target")] : []),
      ...(money ? [it("/whatsapp", "WhatsApp autopilot", "chat")] : []),
      ...(can(ctx.role, "training.manage") ? [it("/training", "Workouts and diet", "dumbbell")] : []),
    ] },
    { label: "Gym", items: can(ctx.role, "staff.manage") ? [it("/staff", "Staff and roles", "shield"), it("/settings", "Settings", "settings")] : [it("/settings", "My account", "settings")] },
  ].filter((g) => g.items.length);
  const all = groups.flatMap((g) => g.items);
  const pick = (h: string) => all.find((i) => i.href === h);
  const tabs = [pick("/dashboard"), pick("/members"), pick("/checkin"), pick("/payments") ?? pick("/classes")].filter(Boolean) as NavItem[];
  const logout = (
    <form action={logoutAction}><button type="submit" className="out"><Icon name="logout" size={18} />Log out</button></form>
  );
  return (
    <div className="app">
      <aside className="side" aria-label="Main">
        <a className="brand" href="/dashboard"><i />{BRAND}</a>
        <div className="gymcard"><b>{ctx.org.name}</b><small>{ROLE_LABEL[ctx.role]}</small></div>
        <form className="qs" action="/members" role="search">
          <Icon name="search" size={18} />
          <input type="search" name="q" placeholder="Find a member" aria-label="Find a member by name, ID or mobile" />
        </form>
        <nav aria-label="Sections"><NavLinks groups={groups} /></nav>
        <div className="who">
          <span className="av s">{initials(ctx.name)}</span>
          <span className="wn"><b>{ctx.name}</b><small>{ROLE_LABEL[ctx.role]}</small></span>
          {logout}
        </div>
      </aside>
      <header className="mtop">
        <a className="brand" href="/dashboard"><i /><span><b>{ctx.org.name}</b><small>{BRAND}</small></span></a>
        <a className="ib" href="/members" aria-label="Find a member"><Icon name="search" size={22} /></a>
      </header>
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
      <MobileNav tabs={tabs} groups={groups} footer={
        <div className="sheetfoot"><span><b>{ctx.name}</b><small>{ROLE_LABEL[ctx.role]} · {ctx.org.name}</small></span>{logout}</div>
      } />
    </div>
  );
}
