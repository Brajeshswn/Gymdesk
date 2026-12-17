import { redirect } from "next/navigation";
import { getCtx } from "@/lib/auth";
import { canUseApp } from "@/lib/subscription";
import { freePlanFor, getPlatform } from "@/lib/services/platform";
import { chooseFreePlanAction } from "@/app/actions";
import { logoutAction } from "@/app/actions";

export const metadata = { title: "Account locked" };

export default async function Locked() {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  if (canUseApp(ctx.subscription.status) || ctx.supportBy) redirect("/dashboard");
  const p = await getPlatform();
  const s = ctx.subscription.status;
  const free = s !== "suspended" && ctx.role === "owner" ? await freePlanFor(ctx.orgId) : null;
  return (
    <main style={{ maxWidth: 640, margin: "10vh auto" }}>
      <div className="res no">
        <h1 style={{ marginBottom: 10 }}>{s === "suspended" ? "This account is suspended" : s === "trial_ended" ? "Your free trial has ended" : "Your subscription has expired"}</h1>
        <p>{ctx.org.name}'s data is safe. To keep using {p.name}, choose a plan and pay the subscription.{s === "suspended" && ctx.org.suspendedReason ? ` Reason: ${ctx.org.suspendedReason}` : ""}</p>
        <p>Contact {p.name} support{p.supportPhone ? ` on ${p.supportPhone}` : ""}{p.supportEmail ? ` or ${p.supportEmail}` : ""}.</p>
        {free && (free.fits
          ? <form action={chooseFreePlanAction} style={{ margin: "14px 0" }}><button className="btn p" type="submit">Continue on the {free.plan.name} plan (up to {free.plan.memberLimit} members)</button></form>
          : <p>The {free.plan.name} plan allows {free.plan.memberLimit} active members and you have {free.members}, so a paid plan is needed.</p>)}
        <form action={logoutAction}><button className="btn" type="submit">Log out</button></form>
      </div>
    </main>
  );
}
