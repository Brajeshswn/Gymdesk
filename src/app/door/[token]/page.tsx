import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { fmtDate } from "@/lib/dates";
import { inr } from "@/lib/money";
import { doorCheckin } from "@/lib/services/portal";

export const metadata = { title: "Check in", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Members scan the QR on the gym door with their phone camera; this checks them in. */
export default async function Door({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await doorCheckin(token, (await cookies()).get("gd_member")?.value);
  if (r.kind === "bad_door") notFound();
  if (r.kind === "unknown") return (
    <div className="door"><div className="res no"><h3>{r.gym}</h3><div className="num">Open your member link first</div>
      <p>We don't know who you are on this phone yet. Open the membership link the gym sent you on WhatsApp, then scan this QR again. You only need to do this once.</p></div></div>
  );
  const x = r.result;
  if (x.kind === "denied") return (
    <div className="door"><div className="res no" role="alert"><h3>Entry denied</h3><div className="num">{x.name}</div><p>{x.reason} Please see the front desk.</p>
      <a className="btn p" href={`/m/${r.token}#pay`}>Renew now</a></div></div>
  );
  if (x.kind !== "ok") notFound();
  return (
    <div className="door"><div className={"res " + (x.due > 0 || x.status === "expiring" ? "warn" : "ok")} role="status">
      <h3>{x.already ? "Already checked in today" : `Welcome to ${r.gym}`}</h3>
      <div className="num">{x.name}</div>
      <p>{x.plan}, valid till {fmtDate(x.endDate)} ({x.daysLeft} days left).{x.due > 0 && <b> Dues of {inr(x.due)} pending.</b>}</p>
      <a className="btn" href={`/m/${r.token}`}>Open my membership</a>
    </div></div>
  );
}
