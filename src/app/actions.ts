"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { endSession, getCtx, hashPassword, requireCtx, startSession, verifyPassword } from "@/lib/auth";
import { can, type Permission } from "@/lib/permissions";
import { toPaise } from "@/lib/money";
import { fmtDate, today } from "@/lib/dates";
import { UserError, PAY_MODES, collectDue, freeze, unfreeze } from "@/lib/services/core";
import { addStaff, createGym, savePlan, setStaffActive, updateGym } from "@/lib/services/gym";
import { chooseFreePlan, startTrial } from "@/lib/services/platform";
import { createMember, renew, updateMember } from "@/lib/services/members";
import { checkIn } from "@/lib/services/checkin";
import { archiveClass, book, cancelBooking, createClass } from "@/lib/services/classes";
import { createLead, setLeadStage, STAGES } from "@/lib/services/leads";
import { markMessage, retryMessage, runGymAutomation } from "@/lib/services/automation";
import { decideClaim, newDoorCode, newPortalLink } from "@/lib/services/portal";
import { addMeasurement, deleteTemplate, saveTemplate, setMemberPlans } from "@/lib/services/progress";
import { addExpense, deleteExpense, EXPENSE_CATEGORIES } from "@/lib/services/expenses";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const opt = (fd: FormData, k: string) => s(fd, k) || null;
const withQ = (to: string, k: string, v: string) => {
  const [path, hash] = to.split("#");
  return path + (path.includes("?") ? "&" : "?") + k + "=" + encodeURIComponent(v) + (hash ? "#" + hash : "");
};

/** Runs an action; known problems go back to the form as a message, success goes on with a confirmation. */
async function run(back: string, fn: () => Promise<{ to?: string; msg?: string } | void>) {
  let res: { to?: string; msg?: string } | void;
  try {
    res = await fn();
  } catch (e) {
    if (e instanceof UserError) redirect(withQ(back, "error", e.message));
    if (e instanceof z.ZodError) redirect(withQ(back, "error", e.issues[0]?.message ?? "Please check the form."));
    throw e;
  }
  revalidatePath("/", "layout");
  redirect(withQ(res?.to ?? back, "ok", res?.msg ?? "Saved"));
}

async function ctxWith(p?: Permission) {
  return requireCtx(p);
}

const phone = z.string().trim().regex(/^[+\d][\d\s-]{6,16}$/, "Enter a valid mobile number.");
const payMode = z.enum(PAY_MODES);

// ---------- auth ----------

export async function signupAction(fd: FormData) {
  await run("/signup", async () => {
    const d = z.object({
      gymName: z.string().min(2, "Enter your gym's name."),
      ownerName: z.string().min(2, "Enter your name."),
      email: z.email("Enter a valid email."),
      password: z.string().min(8, "Use at least 8 characters for the password."),
      phone: z.string().optional(),
    }).parse(Object.fromEntries(fd));
    const { org, owner } = await createGym({ ...d, passwordHash: await hashPassword(d.password) });
    await startTrial(org.id);
    await startSession(owner.id);
    return { to: "/dashboard", msg: "Welcome! Add your GSTIN in Settings, then add your first member." };
  });
}

export async function loginAction(fd: FormData) {
  const email = s(fd, "email").toLowerCase();
  const [u] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  const ok = u && u.active && (await verifyPassword(s(fd, "password"), u.passwordHash));
  if (!ok) redirect("/login?error=" + encodeURIComponent("Wrong email or password."));
  const [org] = await db.select({ suspended: schema.orgs.suspended }).from(schema.orgs).where(eq(schema.orgs.id, u.orgId));
  if (org?.suspended) redirect("/login?error=" + encodeURIComponent("This gym's account is suspended. Please contact Gym Desk support."));
  await startSession(u.id);
  redirect("/dashboard");
}

export async function logoutAction() {
  const ctx = await getCtx();
  await endSession();
  // Support sessions go back to the Super Admin screen for that gym.
  redirect(ctx?.supportBy ? `/admin/gyms/${ctx.orgId}` : "/login");
}

// ---------- members ----------

const memberFields = z.object({
  name: z.string().trim().min(2, "Enter the member's name."),
  phone,
  email: z.union([z.literal(""), z.email("Enter a valid email.")]).optional(),
  gender: z.string().optional(), dob: z.string().optional(), goal: z.string().optional(),
  trainerId: z.string().optional(), stateCode: z.string().optional(), notes: z.string().optional(),
});

export async function createMemberAction(fd: FormData) {
  await run("/members/new" + (s(fd, "leadId") ? "?lead=" + s(fd, "leadId") : ""), async () => {
    const ctx = await ctxWith("members.edit");
    const d = memberFields.parse(Object.fromEntries(fd));
    const planId = opt(fd, "planId");
    const { member } = await createMember(ctx, {
      ...d, planId, startDate: opt(fd, "startDate") ?? undefined,
      discountPaise: can(ctx.role, "payments.discount") ? toPaise(s(fd, "discount") || 0) : 0,
      paidPaise: toPaise(s(fd, "paid") || 0), mode: payMode.parse(s(fd, "mode") || "upi"), reference: opt(fd, "reference"),
      leadId: opt(fd, "leadId"),
    });
    return { to: `/members/${member.id}`, msg: `${member.name} added as ${member.code}.` };
  });
}

export async function updateMemberAction(fd: FormData) {
  const id = s(fd, "id");
  await run(`/members/${id}`, async () => {
    const ctx = await ctxWith("members.edit");
    await updateMember(ctx, id, memberFields.parse(Object.fromEntries(fd)));
    return { msg: "Details updated." };
  });
}

export async function renewAction(fd: FormData) {
  const id = s(fd, "memberId");
  await run(`/members/${id}`, async () => {
    const ctx = await ctxWith("payments.collect");
    const { membership, invoice } = await renew(ctx, id, {
      planId: z.uuid("Pick a plan.").parse(s(fd, "planId")), startDate: opt(fd, "startDate") ?? undefined,
      discountPaise: can(ctx.role, "payments.discount") ? toPaise(s(fd, "discount") || 0) : 0,
      paidPaise: toPaise(s(fd, "paid") || 0), mode: payMode.parse(s(fd, "mode")), reference: opt(fd, "reference"),
    });
    return { msg: `Renewed until ${fmtDate(membership.endDate)}. Invoice ${invoice.number} created.` };
  });
}

export async function collectAction(fd: FormData) {
  const id = s(fd, "memberId");
  const back = s(fd, "back") || `/members/${id}`;
  await run(back, async () => {
    const ctx = await ctxWith("payments.collect");
    await collectDue(ctx, id, toPaise(s(fd, "amount")), payMode.parse(s(fd, "mode")), opt(fd, "reference"));
    return { msg: "Payment recorded." };
  });
}

export async function freezeAction(fd: FormData) {
  const id = s(fd, "memberId");
  await run(`/members/${id}`, async () => {
    const ctx = await ctxWith("payments.collect");
    if (s(fd, "op") === "unfreeze") { await unfreeze(ctx, id); return { msg: "Unfrozen. The end date moved out by the days it was frozen." }; }
    await freeze(ctx, id);
    return { msg: "Membership frozen." };
  });
}

export async function checkinAction(fd: FormData) {
  const ctx = await ctxWith("checkin");
  const r = await checkIn(ctx, s(fd, "q"));
  const back = s(fd, "back");
  if (back.startsWith("/members/")) {
    redirect(withQ(back, r.kind === "ok" ? "ok" : "error", r.kind === "ok" ? "Checked in." : r.kind === "denied" ? r.reason : "Member not found."));
  }
  revalidatePath("/checkin");
  redirect("/checkin?r=" + encodeURIComponent(JSON.stringify(r)));
}

// ---------- classes ----------

export async function createClassAction(fd: FormData) {
  await run("/classes/new", async () => {
    const ctx = await ctxWith("classes.manage");
    await createClass(ctx, {
      name: z.string().min(2, "Name the class.").parse(s(fd, "name")), trainerId: opt(fd, "trainerId"),
      weekdays: fd.getAll("weekdays").map(Number), startTime: s(fd, "startTime"),
      durationMin: Number(s(fd, "durationMin")) || 60, capacity: Number(s(fd, "capacity")) || 20,
    });
    return { to: "/classes", msg: "Class added to the schedule." };
  });
}

export async function archiveClassAction(fd: FormData) {
  await run("/classes", async () => {
    await archiveClass(await ctxWith("classes.manage"), s(fd, "classId"));
    return { msg: "Class removed from the schedule." };
  });
}

export async function bookAction(fd: FormData) {
  const back = `/classes/${s(fd, "classId")}/${s(fd, "day")}`;
  await run(back, async () => {
    const st = await book(await ctxWith("classes.book"), s(fd, "classId"), z.uuid("Pick a member.").parse(s(fd, "memberId")), s(fd, "day"));
    return { msg: st === "booked" ? "Booked." : "Class is full, added to the waitlist." };
  });
}

export async function cancelBookingAction(fd: FormData) {
  const back = `/classes/${s(fd, "classId")}/${s(fd, "day")}`;
  await run(back, async () => {
    await cancelBooking(await ctxWith("classes.book"), s(fd, "bookingId"));
    return { msg: "Booking cancelled." };
  });
}

// ---------- leads ----------

export async function createLeadAction(fd: FormData) {
  await run("/leads", async () => {
    const ctx = await ctxWith("leads.manage");
    await createLead(ctx, {
      name: z.string().min(2, "Enter a name.").parse(s(fd, "name")), phone: phone.parse(s(fd, "phone")), source: s(fd, "source"),
      interestPlanId: opt(fd, "interestPlanId"), followUpOn: opt(fd, "followUpOn"), notes: opt(fd, "notes"),
    });
    return { msg: "Enquiry saved." };
  });
}

export async function leadStageAction(fd: FormData) {
  await run("/leads", async () => {
    await setLeadStage(await ctxWith("leads.manage"), s(fd, "leadId"), z.enum(STAGES).parse(s(fd, "stage")), opt(fd, "followUpOn"));
    return { msg: "Lead updated." };
  });
}

// ---------- member app, UPI, progress, expenses ----------

const num = (fd: FormData, k: string) => (s(fd, k) === "" ? null : Number(s(fd, k)));

export async function newPortalLinkAction(fd: FormData) {
  const id = s(fd, "memberId");
  await run(`/members/${id}#app`, async () => {
    await newPortalLink(await ctxWith("members.edit"), id);
    return { msg: "New member app link made. The old one no longer works." };
  });
}

export async function addMeasurementAction(fd: FormData) {
  const id = s(fd, "memberId");
  await run(`/members/${id}#progress`, async () => {
    await addMeasurement(await ctxWith("training.manage"), id, {
      day: opt(fd, "day") ?? undefined, weightKg: num(fd, "weight"), bodyFat: num(fd, "fat"), chest: num(fd, "chest"), waist: num(fd, "waist"),
      hips: num(fd, "hips"), arms: num(fd, "arms"), thighs: num(fd, "thighs"), notes: opt(fd, "notes"),
    });
    return { msg: "Measurements saved." };
  });
}

export async function memberPlansAction(fd: FormData) {
  const id = s(fd, "memberId");
  await run(`/members/${id}#training`, async () => {
    await setMemberPlans(await ctxWith("training.manage"), id, { workoutPlan: opt(fd, "workoutPlan"), dietPlan: opt(fd, "dietPlan") });
    return { msg: "Plans saved. The member sees them in their app." };
  });
}

export async function saveTemplateAction(fd: FormData) {
  await run("/training", async () => {
    await saveTemplate(await ctxWith("training.manage"), { id: opt(fd, "id"), kind: z.enum(["workout", "diet"]).parse(s(fd, "kind")), name: s(fd, "name"), body: s(fd, "body") });
    return { msg: "Template saved." };
  });
}

export async function deleteTemplateAction(fd: FormData) {
  await run("/training", async () => {
    await deleteTemplate(await ctxWith("training.manage"), s(fd, "id"));
    return { msg: "Template deleted." };
  });
}

export async function addExpenseAction(fd: FormData) {
  await run("/expenses", async () => {
    await addExpense(await ctxWith("expenses.manage"), {
      day: s(fd, "day") || today(), category: z.enum(EXPENSE_CATEGORIES).parse(s(fd, "category")), amountPaise: toPaise(s(fd, "amount") || 0),
      mode: payMode.parse(s(fd, "mode") || "cash"), note: opt(fd, "note"),
    });
    return { msg: "Expense recorded." };
  });
}

export async function deleteExpenseAction(fd: FormData) {
  await run("/expenses", async () => {
    await deleteExpense(await ctxWith("expenses.manage"), s(fd, "id"));
    return { msg: "Expense removed." };
  });
}

export async function decideClaimAction(fd: FormData) {
  await run("/payments", async () => {
    const ok = s(fd, "op") === "confirm";
    await decideClaim(await ctxWith("payments.collect"), s(fd, "id"), ok);
    return { msg: ok ? "UPI payment confirmed and recorded." : "Marked as not received." };
  });
}

export async function newDoorCodeAction() {
  await run("/settings/door", async () => {
    await newDoorCode(await ctxWith("staff.manage"));
    return { msg: "New door QR made. Print it and replace the old one." };
  });
}

// ---------- WhatsApp autopilot ----------

export async function automationSettingsAction(fd: FormData) {
  await run("/settings#autopilot", async () => {
    const ctx = await ctxWith("staff.manage");
    const rp = s(fd, "reportPhone");
    if (rp) phone.parse(rp);
    await updateGym(ctx, {
      autoReminders: fd.get("autoReminders") === "on", expiryNotice: fd.get("expiryNotice") === "on", dailyReport: fd.get("dailyReport") === "on",
      reportPhone: rp || null, expiredTemplate: s(fd, "expiredTemplate") || undefined, gstin: ctx.org.gstin,
    });
    return { msg: "WhatsApp autopilot settings saved." };
  });
}

export async function runAutomationNowAction() {
  await run("/whatsapp", async () => {
    const ctx = await ctxWith("staff.manage");
    const r = await runGymAutomation(ctx.org);
    const made = r.reminders + r.expired + (r.report ? 1 : 0);
    return { msg: made ? `Today's run made ${made} new message${made === 1 ? "" : "s"}: ${r.sent} sent, ${r.queued} waiting for you to send.` : "Nothing new to send today. Everyone due has already been messaged." };
  });
}

export async function markMessageAction(fd: FormData) {
  await run("/whatsapp", async () => {
    const ctx = await ctxWith("payments.collect");
    const st = z.enum(["sent", "skipped"]).parse(s(fd, "status"));
    await markMessage(ctx, s(fd, "id"), st);
    return { msg: st === "sent" ? "Marked as sent." : "Removed from the list." };
  });
}

export async function retryMessageAction(fd: FormData) {
  await run("/whatsapp?s=failed", async () => {
    const r = await retryMessage(await ctxWith("payments.collect"), s(fd, "id"));
    return { msg: r === "sent" ? "Sent." : "WhatsApp refused it again. Check the error shown." };
  });
}

// ---------- settings ----------

export async function updateGymAction(fd: FormData) {
  await run("/settings", async () => {
    const ctx = await ctxWith("staff.manage");
    await updateGym(ctx, {
      name: z.string().min(2, "Enter the gym's name.").parse(s(fd, "name")), gstin: s(fd, "gstin"), address: opt(fd, "address"), upiId: opt(fd, "upiId"),
      gstRate: z.coerce.number().int().min(0).max(28).parse(s(fd, "gstRate")), pricesIncludeGst: fd.get("pricesIncludeGst") === "on",
      reminderDays: z.coerce.number().int().min(1).max(60).parse(s(fd, "reminderDays")), reminderTemplate: s(fd, "reminderTemplate"),
    });
    return { msg: "Gym details saved." };
  });
}

export async function savePlanAction(fd: FormData) {
  await run("/settings", async () => {
    const ctx = await ctxWith("staff.manage");
    await savePlan(ctx, {
      id: opt(fd, "id") ?? undefined, name: z.string().min(2, "Name the plan.").parse(s(fd, "name")),
      kind: z.enum(["gym", "pt", "class_pack"]).parse(s(fd, "kind") || "gym"),
      durationDays: Number(s(fd, "durationDays")), pricePaise: toPaise(s(fd, "price")),
      sessions: s(fd, "sessions") ? Number(s(fd, "sessions")) : null, active: fd.get("active") !== "off",
    });
    return { msg: "Plan saved." };
  });
}

export async function addStaffAction(fd: FormData) {
  await run("/staff", async () => {
    const ctx = await ctxWith("staff.manage");
    const d = z.object({
      name: z.string().min(2, "Enter a name."), email: z.email("Enter a valid email."),
      password: z.string().min(8, "Give them a temporary password of at least 8 characters."),
      role: z.enum(["owner", "manager", "front_desk", "trainer"]), phone: z.string().optional(), speciality: z.string().optional(),
    }).parse(Object.fromEntries(fd));
    await addStaff(ctx, { ...d, passwordHash: await hashPassword(d.password) });
    return { msg: `${d.name} can now log in with ${d.email}.` };
  });
}

export async function staffActiveAction(fd: FormData) {
  await run("/staff", async () => {
    await setStaffActive(await ctxWith("staff.manage"), s(fd, "userId"), s(fd, "active") === "1");
    return { msg: "Staff updated." };
  });
}

export async function changePasswordAction(fd: FormData) {
  await run("/settings", async () => {
    const ctx = await requireCtx();
    const [u] = await db.select().from(schema.users).where(and(eq(schema.users.id, ctx.userId), eq(schema.users.orgId, ctx.orgId)));
    if (!(await verifyPassword(s(fd, "current"), u.passwordHash))) throw new UserError("Current password is wrong.");
    const next = z.string().min(8, "Use at least 8 characters.").parse(s(fd, "next"));
    await db.update(schema.users).set({ passwordHash: await hashPassword(next) }).where(eq(schema.users.id, u.id));
    return { msg: "Password changed." };
  });
}

export async function chooseFreePlanAction() {
  const ctx = await getCtx();
  if (!ctx || ctx.role !== "owner") redirect("/login");
  await chooseFreePlan(ctx.orgId);
  revalidatePath("/", "layout");
  redirect("/dashboard?ok=" + encodeURIComponent("You're on the Free plan now. Upgrade any time as you grow."));
}
