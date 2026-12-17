import Link from "next/link";
import { requireCtx } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { fmtDate } from "@/lib/dates";
import { KIND_LABEL, listMessages, messageCounts, waNumber, whatsappApiReady, type MsgKind } from "@/lib/services/automation";
import { markMessageAction, retryMessageAction, runAutomationNowAction } from "@/app/actions";
import { Flash, type SP } from "@/components/ui";

export const metadata = { title: "WhatsApp autopilot" };
const TABS = [["queued", "To send"], ["sent", "Sent"], ["failed", "Failed"], ["all", "All"]] as const;

export default async function WhatsApp({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const ctx = await requireCtx("payments.collect");
  const tab = (TABS.find(([k]) => k === sp.s)?.[0] ?? "queued") as (typeof TABS)[number][0];
  const [rows, c] = await Promise.all([listMessages(ctx, tab), messageCounts(ctx)]);
  const api = whatsappApiReady();
  const owner = can(ctx.role, "staff.manage");
  const o = ctx.org;
  return (
    <>
      <div className="top"><div><h1>WhatsApp autopilot</h1><div className="sub">Renewal reminders, expiry nudges and your morning report, every day around 9 AM</div></div>
        {owner && <div className="r"><Link className="btn" href="/settings#autopilot">Settings</Link><form action={runAutomationNowAction}><button className="btn p" type="submit">Run today's messages now</button></form></div>}</div>
      <Flash sp={sp} />
      <div className={"flash " + (api ? "ok" : "warn")}>
        {api
          ? "Automatic sending is on. Messages go out from your gym's WhatsApp Business number by themselves."
          : "Automatic sending isn't connected yet, so today's messages wait here. Tap Send on WhatsApp for each one: it opens WhatsApp with the message already typed."}
      </div>
      <div className="kpis">
        <div className="kpi w"><span>Waiting to send</span><div className="num">{c.queued}</div></div>
        <div className="kpi"><span>Sent today</span><div className="num">{c.sentToday}</div></div>
        <div className="kpi"><span>Morning report</span><div className="num" style={{ fontSize: 20 }}>{c.reportStatus === "sent" ? "Sent" : c.reportStatus === "queued" ? "Ready to send" : c.reportStatus === "failed" ? "Failed" : o.dailyReport ? "Not yet" : "Off"}</div></div>
        <div className={"kpi " + (c.failed ? "x" : "")}><span>Failed</span><div className="num">{c.failed}</div></div>
      </div>
      <div className="seg" style={{ marginBottom: 14 }}>
        {TABS.map(([k, l]) => <Link key={k} className={tab === k ? "on" : ""} href={`/whatsapp?s=${k}`}>{l}</Link>)}
      </div>
      <div className="panel"><div className="list">
        {rows.length ? rows.map((m) => (
          <div className="li msg" key={m.id}>
            <div className="t">
              <b>{m.memberId ? <Link href={`/members/${m.memberId}`}>{m.toName}</Link> : m.toName}</b>
              <small>{KIND_LABEL[m.kind as MsgKind]} · {fmtDate(m.forDay, false)} · {m.toPhone}{m.status === "sent" && ` · sent ${m.channel === "api" ? "automatically" : "by hand"}`}</small>
              <p className="bubble">{m.body}</p>
              {m.error && <small className="od">WhatsApp said: {m.error}</small>}
            </div>
            {(m.status === "queued" || m.status === "failed") && (
              <div className="r">
                <a className="btn s p" target="_blank" rel="noopener" href={`https://wa.me/${waNumber(m.toPhone)}?text=${encodeURIComponent(m.body)}`}>Send on WhatsApp</a>
                <form action={markMessageAction}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="status" value="sent" /><button className="btn s" type="submit">Mark sent</button></form>
                {m.status === "failed" && api && <form action={retryMessageAction}><input type="hidden" name="id" value={m.id} /><button className="btn s" type="submit">Retry</button></form>}
                <form action={markMessageAction}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="status" value="skipped" /><button className="btn s" type="submit">Skip</button></form>
              </div>
            )}
            {m.status === "sent" && <span className="chip active">Sent</span>}
            {m.status === "skipped" && <span className="chip none">Skipped</span>}
          </div>
        )) : <div className="empty">{tab === "queued" ? "Nothing waiting. Every reminder due today has gone out." : "No messages here yet."}</div>}
      </div></div>
    </>
  );
}
