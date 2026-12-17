import Link from "next/link";
import { requireCtx } from "@/lib/auth";
import { inr } from "@/lib/money";
import { fmtDate, TZ } from "@/lib/dates";
import { todaysCheckins, type CheckinResult } from "@/lib/services/checkin";
import { checkinAction } from "@/app/actions";
import { type SP } from "@/components/ui";
import { ScanButton } from "@/components/client";

export const metadata = { title: "Check-in" };

const hm = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: TZ });

function Result({ r }: { r: CheckinResult | null }) {
  if (!r) return <div className="res"><h3>Ready</h3><p>Type a member ID such as M1001 or a mobile number and press Enter. Or scan the QR in the member's app with the camera. Members can also check themselves in by scanning the door QR (Settings, Door QR).</p></div>;
  if (r.kind === "not_found") return <div className="res no" role="alert"><h3>Not found</h3><p>No member with “{r.query}”.</p></div>;
  if (r.kind === "denied") return (
    <div className="res no" role="alert"><h3>Entry denied</h3><div className="num">{r.name}</div><p>{r.reason}</p>
      <Link className="btn p" href={`/members/${r.memberId}#renew`}>Renew now</Link></div>
  );
  const warn = r.due > 0 || r.status === "expiring";
  return (
    <div className={"res " + (warn ? "warn" : "ok")} role="status">
      <h3>{r.already ? `Already checked in today at ${hm(r.already)}` : "Checked in"}</h3>
      <div className="num">{r.name}</div>
      <p>{r.plan}, valid till {fmtDate(r.endDate)} ({r.daysLeft} days left).{r.due > 0 && <b> Collect dues of {inr(r.due)}.</b>}{r.status === "expiring" && <b> Remind about renewal.</b>}</p>
      <Link className="btn s" href={`/members/${r.memberId}`}>Open profile</Link>
    </div>
  );
}

export default async function Checkin({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const ctx = await requireCtx("checkin");
  let r: CheckinResult | null = null;
  try { r = sp.r ? JSON.parse(sp.r) : null; } catch { r = null; }
  const list = await todaysCheckins(ctx);
  return (
    <>
      <div className="top"><h1>Check-in</h1></div>
      <div className="ci">
        <form className="cibox" action={checkinAction}>
          <h2>Front desk</h2>
          <label>Member ID or mobile<input name="q" autoFocus autoComplete="off" placeholder="M1001" required /></label>
          <div className="act"><button className="btn p" type="submit">Check in</button><ScanButton /></div>
        </form>
        <Result r={r} />
      </div>
      <div className="panel"><h2>Today, {list.length} check-ins</h2><div className="list">
        {list.length ? list.map((c) => (
          <div className="li" key={c.id}><div className="t"><Link href={`/members/${c.member_id}`}><b>{c.name}</b></Link><small>{c.code}</small></div><span>{hm(c.at)}</span></div>
        )) : <div className="empty">No check-ins yet today.</div>}
      </div></div>
    </>
  );
}
