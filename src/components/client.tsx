"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Icon } from "./icons";

export type NavItem = { href: string; label: string; icon?: string; short?: string };
export type NavGroup = { label?: string; items: NavItem[] };

const isOn = (path: string, href: string) => path === href || path.startsWith(href + "/");

export function NavLinks({ items, groups }: { items?: NavItem[]; groups?: NavGroup[] }) {
  const path = usePathname();
  const gs = groups ?? [{ items: items ?? [] }];
  return gs.map((g, gi) => (
    <div className="ng" key={gi}>
      {g.label && <div className="ngl">{g.label}</div>}
      {g.items.map((i) => (
        <Link key={i.href} href={i.href} className={"nl" + (isOn(path, i.href) ? " on" : "")} aria-current={isOn(path, i.href) ? "page" : undefined}>
          {i.icon && <Icon name={i.icon} />}<span>{i.label}</span>
        </Link>
      ))}
    </div>
  ));
}

/** Phone navigation: a bottom tab bar with the desk's main jobs, and a "More" sheet with everything else. */
export function MobileNav({ tabs, groups, footer }: { tabs: NavItem[]; groups: NavGroup[]; footer?: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const inTabs = tabs.some((t) => isOn(path, t.href));
  const mid = Math.floor(tabs.length / 2);
  return (
    <>
      <nav className="tabbar" aria-label="Quick">
        {tabs.map((t, i) => (
          <Link key={t.href} href={t.href} onClick={() => setOpen(false)} className={"tab" + (i === mid ? " fab" : "") + (isOn(path, t.href) && !open ? " on" : "")}>
            <Icon name={t.icon ?? "grid"} size={i === mid ? 24 : 22} /><span>{t.short ?? t.label}</span>
          </Link>
        ))}
        <button type="button" className={"tab" + (open || !inTabs ? " on" : "")} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name={open ? "x" : "grid"} size={22} /><span>More</span>
        </button>
      </nav>
      {open && (
        <div className="sheet" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="sheetin" role="dialog" aria-label="All sections">
            <div className="grab" />
            {groups.map((g, gi) => (
              <div key={gi}>
                {g.label && <div className="ngl">{g.label}</div>}
                <div className="sgrid">
                  {g.items.map((i) => (
                    <Link key={i.href} href={i.href} onClick={() => setOpen(false)} className={"sitem" + (isOn(path, i.href) ? " on" : "")}>
                      <Icon name={i.icon ?? "grid"} size={22} /><span>{i.label}</span>
                    </Link>
                  ))}
                </div>
              </div>
            ))}
            {footer}
          </div>
        </div>
      )}
    </>
  );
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

/** Textarea with a "start from a template" picker above it. */
export function TemplateArea({ name, label, defaultValue, templates }: { name: string; label: string; defaultValue: string; templates: { id: string; name: string; body: string }[] }) {
  const [v, setV] = useState(defaultValue);
  return (
    <label>{label}
      {templates.length > 0 && (
        <select value="" onChange={(e) => { const t = templates.find((x) => x.id === e.target.value); if (t && (!v.trim() || confirm("Replace what's written with this template?"))) setV(t.body); }} aria-label={`Start ${label.toLowerCase()} from a template`}>
          <option value="">Start from a template…</option>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      )}
      <textarea name={name} rows={8} value={v} onChange={(e) => setV(e.target.value)} />
    </label>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return <button type="button" className="btn s" onClick={() => navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}>{done ? "Copied" : label}</button>;
}

/** Camera QR scanner for the desk: reads a member's app QR and submits the check-in form. */
export function ScanButton({ inputName = "q" }: { inputName?: string }) {
  const [on, setOn] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const start = async (btn: HTMLButtonElement) => {
    const form = btn.closest("form");
    const BD = (globalThis as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
    if (!BD) { setErr("This browser can't scan. Use Chrome on Android, or a USB QR scanner that types into the box."); return; }
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }); } catch { setErr("Camera permission was refused."); return; }
    setOn(true); setErr(null);
    const video = document.getElementById("scanvideo") as HTMLVideoElement;
    video.srcObject = stream; await video.play();
    const det = new BD({ formats: ["qr_code"] });
    const stop = () => { stream.getTracks().forEach((t) => t.stop()); setOn(false); };
    const tick = async () => {
      if (!video.srcObject) return;
      const codes = await det.detect(video).catch(() => []);
      const v = codes[0]?.rawValue?.trim();
      if (v && form) {
        stop();
        (form.elements.namedItem(inputName) as HTMLInputElement).value = v.slice(0, 40);
        form.requestSubmit();
        return;
      }
      requestAnimationFrame(tick);
    };
    tick();
    (window as unknown as { __stopScan?: () => void }).__stopScan = stop;
  };
  return (
    <>
      <button type="button" className="btn" onClick={(e) => (on ? (window as unknown as { __stopScan?: () => void }).__stopScan?.() : start(e.currentTarget))}>{on ? "Stop camera" : "Scan member QR"}</button>
      <video id="scanvideo" playsInline muted style={{ display: on ? "block" : "none", width: "100%", borderRadius: 12, marginTop: 10 }} />
      {err && <p className="note">{err}</p>}
    </>
  );
}
