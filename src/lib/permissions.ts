export type Role = "owner" | "manager" | "front_desk" | "trainer";

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner", manager: "Manager", front_desk: "Front desk", trainer: "Trainer",
};

export const PERMISSIONS = {
  "reports.view": { label: "See dashboard money and reports", roles: ["owner", "manager"] },
  "members.edit": { label: "Add and edit members", roles: ["owner", "manager", "front_desk"] },
  "payments.collect": { label: "Collect payments and renew", roles: ["owner", "manager", "front_desk"] },
  "payments.discount": { label: "Give discounts", roles: ["owner", "manager"] },
  "checkin": { label: "Check members in", roles: ["owner", "manager", "front_desk", "trainer"] },
  "classes.manage": { label: "Manage class schedule", roles: ["owner", "manager"] },
  "classes.book": { label: "Book members into classes", roles: ["owner", "manager", "front_desk", "trainer"] },
  "leads.manage": { label: "Manage leads", roles: ["owner", "manager", "front_desk"] },
  "training.manage": { label: "Workout and diet plans, measurements", roles: ["owner", "manager", "trainer"] },
  "expenses.manage": { label: "Record expenses", roles: ["owner", "manager"] },
  "staff.manage": { label: "Staff and settings", roles: ["owner"] },
} as const satisfies Record<string, { label: string; roles: Role[] }>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, p: Permission): boolean {
  return (PERMISSIONS[p].roles as readonly Role[]).includes(role);
}
