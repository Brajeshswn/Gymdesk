"use client";
import { useEffect, useState } from "react";
import { rememberMemberAction } from "../actions";

/** Remembers the member on this phone so the door QR can check them in. */
export function Remember({ token }: { token: string }) {
  useEffect(() => { rememberMemberAction(token); }, [token]);
  return null;
}

type Plan = { id: string; name: string; price: number; days: number; upi: string | null; qr: string | null };

/** Choose a plan, pay in any UPI app, then send the UPI reference. */
export function RenewPicker({ plans, token, action }: { plans: Plan[]; token: string; action: (fd: FormData) => void }) {
  const [id, setId] = useState(plans[0]?.id ?? "");
  const p = plans.find((x) => x.id === id);
  if (!p) return null;
  return (
    <div>
      <div className="mplans">{plans.map((x) => (
        <button type="button" key={x.id} className={"mplan " + (x.id === id ? "on" : "")} onClick={() => setId(x.id)}>
          <b>{x.name}</b><span>₹{(x.price / 100).toLocaleString("en-IN")}</span><small>{x.days} days</small>
        </button>
      ))}</div>
      <UpiBox upi={p.upi} qr={p.qr} amount={p.price} token={token} planId={p.id} action={action} />
    </div>
  );
}

export function UpiBox({ upi, qr, amount, token, planId, action }: { upi: string | null; qr: string | null; amount: number; token: string; planId?: string; action: (fd: FormData) => void }) {
  if (!upi) return <p className="note">Pay at the front desk. This gym hasn't added a UPI ID yet.</p>;
  return (
    <>
      <a className="btn p mfull" href={upi}>Pay ₹{(amount / 100).toLocaleString("en-IN")} with UPI app</a>
      {qr && <details className="mqr"><summary>Paying from another phone? Show QR</summary><div dangerouslySetInnerHTML={{ __html: qr }} /></details>}
      <form action={action} className="mclaim">
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="amount" value={(amount / 100).toFixed(2)} />
        {planId && <input type="hidden" name="planId" value={planId} />}
        <label>After paying, enter the UPI reference (UTR)<input name="utr" inputMode="numeric" autoComplete="off" placeholder="12-digit number from your UPI app" required /></label>
        <button className="btn" type="submit">I have paid</button>
      </form>
    </>
  );
}
