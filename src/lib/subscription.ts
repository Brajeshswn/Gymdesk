import { addDays, daysBetween } from "./dates";

export type GymStatus = "trial" | "trial_ended" | "active" | "past_due" | "locked" | "suspended";

export const GYM_STATUS_LABEL: Record<GymStatus, string> = {
  trial: "Trial", trial_ended: "Trial ended", active: "Active", past_due: "Payment due", locked: "Locked, unpaid", suspended: "Suspended",
};

/**
 * Where a gym stands with its Gym Desk subscription.
 * Paid gyms get `graceDays` after the paid-until date before the app locks; trials lock when they end.
 */
export function gymStatus(o: { suspended: boolean; trialEndsOn: string | null; paidUntil: string | null }, today: string, graceDays: number): GymStatus {
  if (o.suspended) return "suspended";
  if (o.paidUntil && o.paidUntil >= today) return "active";
  if (o.paidUntil) return addDays(o.paidUntil, graceDays) >= today ? "past_due" : "locked";
  if (o.trialEndsOn && o.trialEndsOn >= today) return "trial";
  return "trial_ended";
}

/** Can the gym's staff use the app? */
export const canUseApp = (s: GymStatus) => s === "trial" || s === "active" || s === "past_due";

/** A short notice for the gym's staff when the subscription needs attention, or null. */
export function subscriptionNotice(o: { trialEndsOn: string | null; paidUntil: string | null }, s: GymStatus, today: string): string | null {
  if (s === "trial" && o.trialEndsOn) {
    const d = daysBetween(today, o.trialEndsOn);
    return d <= 5 ? `Your free trial ends ${d === 0 ? "today" : `in ${d} day${d === 1 ? "" : "s"}`}. Contact Gym Desk to choose a plan.` : null;
  }
  if (s === "past_due") return "Your Gym Desk subscription payment is due. Pay soon to avoid the account being locked.";
  if (s === "active" && o.paidUntil && daysBetween(today, o.paidUntil) <= 5) return `Your Gym Desk subscription renews on ${o.paidUntil}.`;
  return null;
}

/** Monthly recurring revenue from one gym, in paise. Annual plans count as a twelfth. */
export function mrrPaise(plan: { monthPaise: number; yearPaise: number | null } | null | undefined, cycle: string, s: GymStatus): number {
  if (!plan || !(s === "active" || s === "past_due")) return 0;
  return cycle === "annual" ? Math.round((plan.yearPaise ?? plan.monthPaise * 10) / 12) : plan.monthPaise;
}

export const yearPrice = (p: { monthPaise: number; yearPaise: number | null }) => p.yearPaise ?? p.monthPaise * 10;
