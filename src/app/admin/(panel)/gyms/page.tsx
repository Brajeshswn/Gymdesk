import Link from "next/link";
import { fmtDate } from "@/lib/dates";
import { listGyms } from "@/lib/services/platform";
import { Flash, type SP } from "@/components/ui";
import { GymChip } from "./status";

export const metadata = { title: "Gyms" };
const FILTERS = [["all", "All"], ["active", "Active"], ["trial", "Trial"], ["past_due", "Payment due"], ["locked", "Locked"], ["trial_ended", "Trial ended"], ["suspended", "Suspended"]] as const;

export default async function Gyms({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const q = sp.q ?? "", st = sp.status ?? "all";
  const all = await listGyms({ q });
  const rows = st === "all" ? all : all.filter((g) => g.status === st);
  return (
    <>
      <div className="top"><h1>Gyms</h1><Link className="btn p" href="/admin/gyms/new">Onboard a gym</Link></div>
      <Flash sp={sp} />
      <form className="bar" action="/admin/gyms"><input type="search" name="q" defaultValue={q} placeholder="Search gym, city, owner, email or mobile" aria-label="Search gyms" /><input type="hidden" name="status" value={st} /><button className="btn" type="submit">Search</button></form>
      <div className="seg" style={{ marginBottom: 14 }}>{FILTERS.map(([k, l]) => <Link key={k} className={st === k ? "on" : ""} href={`/admin/gyms?${new URLSearchParams({ q, status: k })}`}>{l} {k === "all" ? all.length : all.filter((g) => g.status === k).length}</Link>)}</div>
      {rows.length ? (
        <div className="tw"><table className="stack">
          <thead><tr><th>Gym</th><th>Plan</th><th>Status</th><th>Active members</th><th>Paid until</th><th>Last active</th></tr></thead>
          <tbody>{rows.map((g) => (
            <tr key={g.id}>
              <td data-l="Gym"><Link href={`/admin/gyms/${g.id}`}>{g.name}</Link><br /><small className="sub">{g.city ?? "—"} · {g.owner}</small></td>
              <td data-l="Plan">{g.plan?.name ?? "—"} · {g.cycle}</td>
              <td data-l="Status"><GymChip s={g.status} /></td>
              <td data-l="Members">{g.members}{g.plan?.memberLimit ? ` / ${g.plan.memberLimit}` : ""}</td>
              <td data-l="Paid until">{g.paidUntil ? fmtDate(g.paidUntil) : g.trialEndsOn ? `Trial till ${fmtDate(g.trialEndsOn, false)}` : "—"}</td>
              <td data-l="Last active">{fmtDate(g.lastActive)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : <div className="empty">No gyms match.</div>}
    </>
  );
}
