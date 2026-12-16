"use server";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { endSession, hashPassword, requireCtx, setBranchCookie, startSession, verifyPassword } from "@/lib/auth";
import { can, type Permission } from "@/lib/permissions";
import { toPaise } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { UserError, PAY_MODES, collectDue, freeze, unfreeze } from "@/lib/services/core";
import { addBranch, addStaff, createGym, savePlan, setStaffActive, updateGym } from "@/lib/services/gym";
import { createMember, renew, updateMember } from "@/lib/services/members";
import { checkIn } from "@/lib/services/checkin";
import { archiveClass, book, cancelBooking, createClass } from "@/lib/services/classes";
import { createLead, setLeadStage, STAGES } from "@/lib/services/leads";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const opt = (fd: FormData, k: string) => s(fd, k) || null;
const withQ = (path: string, k: string, v: string) => path + (path.includes("?") ? "&" : "?") + k + "=" + encodeURIComponent(v);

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
    const { owner } = await createGym({ ...d, passwordHash: await hashPassword(d.password) });
    await startSession(owner.id);
    return { to: "/dashboard", msg: "Welcome! Add your GSTIN in Settings, then add your first member." };
  });
}

export async function loginAction(fd: FormData) {
  const email = s(fd, "email").toLowerCase();
  const [u] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  const ok = u && u.active && (await verifyPassword(s(fd, "password"), u.passwordHash));
  if (!ok) redirect("/login?error=" + encodeURIComponent("Wrong email or password."));
  await startSession(u.id);
  redirect("/dashboard");
}

export async function logoutAction() {
  await endSession();
  redirect("/login");
}

export async function switchBranchAction(fd: FormData) {
  await requireCtx();
  await setBranchCookie(s(fd, "branch") || "all");
  // Go back to the page the switch was made on.
  let back = "/dashboard";
  try { const u = new URL((await headers()).get("referer") ?? ""); back = u.pathname; } catch {}
  redirect(back);
}

// ---------- members ----------

const memberFields = z.object({
  name: z.string().trim().min(2, "Enter the member's name."),
  phone,
  email: z.union([z.literal(""), z.email("Enter a valid email.")]).optional(),
  gender: z.string().optional(), dob: z.string().optional(), goal: z.string().optional(),
  branchId: z.uuid("Pick a branch."), trainerId: z.string().optional(), stateCode: z.string().optional(), notes: z.string().optional(),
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
      name: z.string().min(2, "Name the class.").parse(s(fd, "name")), branchId: s(fd, "branchId"), trainerId: opt(fd, "trainerId"),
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
      branchId: s(fd, "branchId"), interestPlanId: opt(fd, "interestPlanId"), followUpOn: opt(fd, "followUpOn"), notes: opt(fd, "notes"),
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

export async function addBranchAction(fd: FormData) {
  await run("/settings", async () => {
    await addBranch(await ctxWith("staff.manage"), z.string().min(2, "Name the branch.").parse(s(fd, "name")), s(fd, "address"));
    return { msg: "Branch added." };
  });
}

export async function addStaffAction(fd: FormData) {
  await run("/staff", async () => {
    const ctx = await ctxWith("staff.manage");
    const d = z.object({
      name: z.string().min(2, "Enter a name."), email: z.email("Enter a valid email."),
      password: z.string().min(8, "Give them a temporary password of at least 8 characters."),
      role: z.enum(["owner", "manager", "front_desk", "trainer"]), phone: z.string().optional(), branchId: z.string().optional(), speciality: z.string().optional(),
    }).parse(Object.fromEntries(fd));
    await addStaff(ctx, { ...d, branchId: d.branchId || null, passwordHash: await hashPassword(d.password) });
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
