import type { ReactNode } from "react";
import { STATUS_LABEL, type MemberStatus } from "@/lib/status";

export function Flash({ sp }: { sp: { ok?: string; error?: string } }) {
  if (sp.error) return <div className="flash err" role="alert">{sp.error}</div>;
  if (sp.ok) return <div className="flash ok" role="status">{sp.ok}</div>;
  return null;
}

export const Chip = ({ s }: { s: MemberStatus }) => <span className={"chip " + s}>{STATUS_LABEL[s]}</span>;

export function Bars({ rows, fmt = (v) => String(Math.round(v)) }: { rows: { label: string; v: number; hl?: boolean }[]; fmt?: (v: number) => string }) {
  if (!rows.length) return <div className="empty">No data yet.</div>;
  const mx = Math.max(1, ...rows.map((r) => r.v));
  return (
    <div className="bars">
      {rows.map((r) => (
        <div className="br" key={r.label}>
          <span title={r.label}>{r.label}</span>
          <div className="trk"><i className={r.hl ? "hl" : ""} style={{ width: `${(r.v / mx) * 100}%` }} /></div>
          <b>{fmt(r.v)}</b>
        </div>
      ))}
    </div>
  );
}

export function Kpi({ label, value, tone, href }: { label: string; value: ReactNode; tone?: "w" | "x"; href?: string }) {
  const inner = <><span>{label}</span><div className="num">{value}</div></>;
  return href ? <a className={"kpi " + (tone ?? "")} href={href}>{inner}</a> : <div className={"kpi " + (tone ?? "")}>{inner}</div>;
}

export const initials = (n: string) => n.split(/\s+/).map((x) => x[0]).join("").slice(0, 2).toUpperCase();

export type SP = Promise<Record<string, string | undefined>>;
