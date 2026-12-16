import { daysBetween } from "./dates";

export type MemberStatus = "active" | "expiring" | "expired" | "frozen" | "none";

export const STATUS_LABEL: Record<MemberStatus, string> = {
  active: "Active", expiring: "Expiring", expired: "Expired", frozen: "Frozen", none: "No plan",
};

export function membershipStatus(
  m: { endDate: string; status: string } | null | undefined,
  todayStr: string,
  reminderDays: number,
): MemberStatus {
  if (!m) return "none";
  if (m.status === "frozen") return "frozen";
  if (m.status === "cancelled" || m.endDate < todayStr) return "expired";
  return daysBetween(todayStr, m.endDate) <= reminderDays ? "expiring" : "active";
}
