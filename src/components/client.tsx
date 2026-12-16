"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

export function NavLinks({ items }: { items: { href: string; label: string }[] }) {
  const path = usePathname();
  return items.map((i) => (
    <Link key={i.href} href={i.href} className={"nl" + (path === i.href || path.startsWith(i.href + "/") ? " on" : "")}>{i.label}</Link>
  ));
}

export function AutoSubmitSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}

export function PrintButton() {
  return <button className="btn p" type="button" onClick={() => window.print()}>Print or save as PDF</button>;
}

/** Plan picker that keeps the "amount paid" field in step with the plan price minus discount. */
export function PlanAmount({ plans, defaultPlan, allowDiscount }: { plans: { id: string; label: string; price: number }[]; defaultPlan?: string; allowDiscount: boolean }) {
  const [plan, setPlan] = useState(defaultPlan || plans[0]?.id || "");
  const [disc, setDisc] = useState(0);
  const price = plans.find((p) => p.id === plan)?.price ?? 0;
  const net = Math.max(0, price - disc);
  const [paid, setPaid] = useState<number | null>(null);
  return (
    <>
      <label>Plan<select name="planId" value={plan} onChange={(e) => { setPlan(e.target.value); setPaid(null); }}>
        {plans.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
      </select></label>
      {allowDiscount && <label>Discount (₹)<input name="discount" type="number" min={0} step="1" value={disc} onChange={(e) => { setDisc(Math.max(0, +e.target.value || 0)); setPaid(null); }} /></label>}
      <label>Amount paid now (₹)<input name="paid" type="number" min={0} max={net} step="1" value={paid ?? net} onChange={(e) => setPaid(+e.target.value || 0)} /></label>
    </>
  );
}

export function ConfirmButton({ children, message, className }: { children: React.ReactNode; message: string; className?: string }) {
  return <button className={className} type="submit" onClick={(e) => { if (!confirm(message)) e.preventDefault(); }}>{children}</button>;
}
