import Link from "next/link";
import { requireCtx } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { inr } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { listMembers } from "@/lib/services/members";
import { Chip, Flash, type SP } from "@/components/ui";

export const metadata = { title: "Members" };

const FILTERS = [["all", "All"], ["active", "Active"], ["expiring", "Ending soon"], ["expired", "Expired"], ["frozen", "Frozen"], ["due", "Has dues"]] as const;
const PAGE = 100;

export default async function Members({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const ctx = await requireCtx();
  const q = sp.q ?? "";
  const f = sp.f ?? "all";
  const page = Math.max(1, Number(sp.page) || 1);
  const all = await listMembers(ctx, { q });
  const count = (k: string) => (k === "all" ? all.length : k === "due" ? all.filter((m) => m.due > 0).length : all.filter((m) => m.status === k).length);
  const rows = all.filter((m) => f === "all" || (f === "due" ? m.due > 0 : m.status === f));
  const shown = rows.slice((page - 1) * PAGE, page * PAGE);
  const href = (o: Record<string, string | number>) => "/members?" + new URLSearchParams({ q, f, ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)])) });
  return (
    <>
      <div className="top"><h1>Members</h1><div className="r">{can(ctx.role, "staff.manage") && <Link className="btn" href="/members/import">Import from Excel</Link>}{can(ctx.role, "members.edit") && <Link className="btn p" href="/members/new">Add member</Link>}</div></div>
      <Flash sp={sp} />
      <form className="bar" action="/members">
        <input type="search" name="q" defaultValue={q} placeholder="Search by name, member ID or mobile" aria-label="Search members" />
        <input type="hidden" name="f" value={f} />
        <button className="btn" type="submit">Search</button>
      </form>
      <div className="seg" style={{ marginBottom: 14 }}>
        {FILTERS.map(([k, l]) => <Link key={k} className={f === k ? "on" : ""} href={href({ f: k, page: 1 })}>{l} {count(k)}</Link>)}
      </div>
      {shown.length ? (
        <div className="tw"><table className="stack">
          <thead><tr><th>Member</th><th>Plan</th><th>Ends</th><th>Status</th><th className="r">Due</th></tr></thead>
          <tbody>{shown.map((m) => (
            <tr key={m.id}>
              <td data-l="Member"><Link href={`/members/${m.id}`}>{m.name}</Link><br /><small className="sub">{m.code} · {m.phone}</small></td>
              <td data-l="Plan">{m.planName ?? "—"}</td>
              <td data-l="Ends">{fmtDate(m.endDate)}</td>
              <td data-l="Status"><Chip s={m.status} /></td>
              <td data-l="Due" className="r nil">{m.due > 0 ? <span className="due">{inr(m.due)}</span> : null}</td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : <div className="empty">{q ? "No members match that search." : "No members here yet."}</div>}
      <div className="act">
        {page > 1 && <Link className="btn" href={href({ page: page - 1 })}>Previous</Link>}
        {page * PAGE < rows.length && <Link className="btn" href={href({ page: page + 1 })}>Next</Link>}
        <span className="sub" style={{ alignSelf: "center" }}>{rows.length} members</span>
      </div>
    </>
  );
}
