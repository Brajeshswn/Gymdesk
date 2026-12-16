"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { endAdminSession, requireAdmin, startAdminSession } from "@/lib/admin-auth";
import { hashPassword, startSession, verifyPassword } from "@/lib/auth";
import { toPaise } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { UserError } from "@/lib/services/core";
import {
  adminAudit, extendTrial, onboardGym, recordSaasPayment, saveSaasPlan, setGymPlan, setSuspended, updatePlatform,
} from "@/lib/services/platform";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const withQ = (path: string, k: string, v: string) => path + (path.includes("?") ? "&" : "?") + k + "=" + encodeURIComponent(v);

async function run(back: string, fn: () => Promise<{ to?: string; msg?: string } | void>) {
  let res: { to?: string; msg?: string } | void;
  try {
    res = await fn();
  } catch (e) {
    if (e instanceof UserError) redirect(withQ(back, "error", e.message));
    if (e instanceof z.ZodError) redirect(withQ(back, "error", e.issues[0]?.message ?? "Please check the form."));
    throw e;
  }
  revalidatePath("/admin", "layout");
  redirect(withQ(res?.to ?? back, "ok", res?.msg ?? "Saved"));
}

const limit = (v: string) => (v === "" || v === "0" ? null : Math.max(1, Number(v) || 0));

export async function adminLoginAction(fd: FormData) {
  const email = s(fd, "email").toLowerCase();
  const [a] = await db.select().from(schema.platformAdmins).where(eq(schema.platformAdmins.email, email)).limit(1);
  if (!a || !a.active || !(await verifyPassword(s(fd, "password"), a.passwordHash))) redirect("/admin/login?error=" + encodeURIComponent("Wrong email or password."));
  await startAdminSession(a.id);
  await adminAudit({ adminId: a.id, name: a.name, email: a.email }, null, "admin.login");
  redirect("/admin");
}

export async function adminLogoutAction() {
  await endAdminSession();
  redirect("/admin/login");
}

export async function onboardGymAction(fd: FormData) {
  await run("/admin/gyms/new", async () => {
    const admin = await requireAdmin();
    const d = z.object({
      gymName: z.string().min(2, "Enter the gym's name."), city: z.string().optional(), ownerName: z.string().min(2, "Enter the owner's name."),
      email: z.email("Enter the owner's email."), phone: z.string().optional(), password: z.string().min(8, "Temporary password needs 8 or more characters."),
      planId: z.uuid("Pick a plan."), trialDays: z.coerce.number().int().min(0).max(90),
    }).parse(Object.fromEntries(fd));
    const org = await onboardGym(admin, { ...d, passwordHash: await hashPassword(d.password) });
    return { to: `/admin/gyms/${org.id}`, msg: `${d.gymName} is set up. The owner logs in with ${d.email} and the temporary password.` };
  });
}

export async function gymPlanAction(fd: FormData) {
  const id = s(fd, "orgId");
  await run(`/admin/gyms/${id}`, async () => {
    await setGymPlan(await requireAdmin(), id, s(fd, "planId"), s(fd, "cycle") === "annual" ? "annual" : "monthly");
    return { msg: "Plan updated." };
  });
}

export async function extendTrialAction(fd: FormData) {
  const id = s(fd, "orgId");
  await run(`/admin/gyms/${id}`, async () => {
    await extendTrial(await requireAdmin(), id, Number(s(fd, "days")) || 7);
    return { msg: "Trial extended." };
  });
}

export async function suspendAction(fd: FormData) {
  const id = s(fd, "orgId");
  await run(`/admin/gyms/${id}`, async () => {
    const on = s(fd, "suspend") === "1";
    await setSuspended(await requireAdmin(), id, on, s(fd, "reason"));
    return { msg: on ? "Gym suspended and its staff signed out." : "Gym reactivated." };
  });
}

export async function saasPaymentAction(fd: FormData) {
  const id = s(fd, "orgId");
  await run(s(fd, "back") || `/admin/gyms/${id}`, async () => {
    const inv = await recordSaasPayment(await requireAdmin(), id, {
      mode: s(fd, "mode") || "Bank transfer", reference: s(fd, "reference") || null, amountPaise: s(fd, "amount") ? toPaise(s(fd, "amount")) : null,
    });
    return { msg: `Payment recorded. Invoice ${inv.number}, paid until ${fmtDate(inv.periodEnd)}.` };
  });
}

/** Support access: opens the gym's app as its owner in this browser, with a banner, a 2-hour limit and an audit entry. */
export async function supportAccessAction(fd: FormData) {
  const admin = await requireAdmin();
  const id = s(fd, "orgId");
  const [owner] = await db.select().from(schema.users).where(eq(schema.users.orgId, id)).orderBy(schema.users.createdAt).limit(1);
  if (!owner) redirect(`/admin/gyms/${id}?error=` + encodeURIComponent("This gym has no staff login."));
  await adminAudit(admin, id, "support.opened", { as: owner.email });
  await startSession(owner.id, admin.adminId);
  redirect("/dashboard");
}

export async function saasPlanAction(fd: FormData) {
  await run("/admin/plans", async () => {
    await saveSaasPlan(await requireAdmin(), {
      id: s(fd, "id") || undefined, name: z.string().min(2, "Name the plan.").parse(s(fd, "name")),
      monthPaise: toPaise(s(fd, "month")), yearPaise: s(fd, "year") ? toPaise(s(fd, "year")) : null,
      memberLimit: limit(s(fd, "memberLimit")), staffLimit: limit(s(fd, "staffLimit")),
      features: s(fd, "features").split("\n").map((x) => x.trim()).filter(Boolean),
      active: s(fd, "active") !== "off", isDefault: fd.get("isDefault") === "on",
    });
    return { msg: "Plan saved." };
  });
}

export async function platformSettingsAction(fd: FormData) {
  await run("/admin/settings", async () => {
    await updatePlatform(await requireAdmin(), {
      name: s(fd, "name") || "Gym Desk", gstin: s(fd, "gstin"), address: s(fd, "address") || null,
      supportPhone: s(fd, "supportPhone") || null, supportEmail: s(fd, "supportEmail") || null,
      trialDays: z.coerce.number().int().min(0).max(90).parse(s(fd, "trialDays")), graceDays: z.coerce.number().int().min(0).max(60).parse(s(fd, "graceDays")),
    });
    return { msg: "Settings saved." };
  });
}

export async function addAdminAction(fd: FormData) {
  await run("/admin/settings", async () => {
    const admin = await requireAdmin();
    const d = z.object({ name: z.string().min(2), email: z.email(), password: z.string().min(10, "Use at least 10 characters for admin passwords.") }).parse(Object.fromEntries(fd));
    const email = d.email.toLowerCase();
    const exists = await db.select().from(schema.platformAdmins).where(eq(schema.platformAdmins.email, email));
    if (exists.length) throw new UserError("That email is already a Super Admin.");
    await db.insert(schema.platformAdmins).values({ name: d.name, email, passwordHash: await hashPassword(d.password) });
    await adminAudit(admin, null, "admin.created", { email });
    return { msg: `${d.name} added as a Super Admin.` };
  });
}
