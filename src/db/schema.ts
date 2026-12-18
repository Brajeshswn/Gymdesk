import { sql } from "drizzle-orm";
import {
  pgTable, uuid, text, integer, boolean, date, timestamp, time, jsonb, pgEnum,
  uniqueIndex, index, primaryKey, smallint,
} from "drizzle-orm/pg-core";

// All money is stored as integer paise (₹1 = 100 paise) to avoid rounding errors.

export const roleEnum = pgEnum("staff_role", ["owner", "manager", "front_desk", "trainer"]);
export const planKindEnum = pgEnum("plan_kind", ["gym", "pt", "class_pack"]);
export const membershipStatusEnum = pgEnum("membership_status", ["active", "frozen", "cancelled"]);
export const payModeEnum = pgEnum("pay_mode", ["upi", "cash", "card", "bank_transfer"]);
export const leadStageEnum = pgEnum("lead_stage", ["new", "contacted", "trial", "won", "lost"]);
export const bookingStatusEnum = pgEnum("booking_status", ["booked", "waitlist", "cancelled", "attended"]);

const id = () => uuid("id").primaryKey().defaultRandom();
const orgId = () => uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" });
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const orgs = pgTable("orgs", {
  id: id(),
  name: text("name").notNull(),
  gstin: text("gstin"),
  address: text("address"),
  stateCode: text("state_code"), // first 2 digits of GSTIN, decides CGST+SGST vs IGST
  gstRate: smallint("gst_rate").notNull().default(18),
  pricesIncludeGst: boolean("prices_include_gst").notNull().default(true),
  upiId: text("upi_id"),
  reminderDays: smallint("reminder_days").notNull().default(7),
  // Subscription to Gym Desk, managed by the Super Admin.
  city: text("city"),
  saasPlanId: uuid("saas_plan_id"),
  billingCycle: text("billing_cycle").notNull().default("monthly"), // monthly | annual
  trialEndsOn: date("trial_ends_on"),
  paidUntil: date("paid_until"),
  suspended: boolean("suspended").notNull().default(false),
  suspendedReason: text("suspended_reason"),
  reminderTemplate: text("reminder_template").notNull().default(
    "Hi {name}, your {plan} membership at {gym} expires on {date}. Renew now to keep training without a break. Pay by UPI here: {link}",
  ),
  /** Printed on the door: members scan it with their phone to check themselves in. */
  doorToken: text("door_token").notNull().default(sql`replace(gen_random_uuid()::text, '-', '')`),
  // WhatsApp autopilot: renewal reminders, expiry notices and the owner's morning report.
  autoReminders: boolean("auto_reminders").notNull().default(true),
  expiryNotice: boolean("expiry_notice").notNull().default(true),
  dailyReport: boolean("daily_report").notNull().default(true),
  reportPhone: text("report_phone"),
  expiredTemplate: text("expired_template").notNull().default(
    "Hi {name}, your {plan} membership at {gym} ended on {date}. We miss you! Renew today and get back on track: {link}",
  ),
  createdAt: createdAt(),
});

export const users = pgTable("users", {
  id: id(),
  orgId: orgId(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  phone: text("phone"),
  passwordHash: text("password_hash").notNull(),
  role: roleEnum("role").notNull(),
  speciality: text("speciality"),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("users_email").on(t.email), index("users_org").on(t.orgId)]);

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** Set when a Super Admin opened this gym for support; shown as a banner and logged. */
  supportAdminId: uuid("support_admin_id"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

export const plans = pgTable("plans", {
  id: id(),
  orgId: orgId(),
  name: text("name").notNull(),
  kind: planKindEnum("kind").notNull().default("gym"),
  durationDays: integer("duration_days").notNull(),
  pricePaise: integer("price_paise").notNull(),
  sessions: integer("sessions"), // for PT / class packs
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [index("plans_org").on(t.orgId)]);

export const members = pgTable("members", {
  id: id(),
  orgId: orgId(),
  code: text("code").notNull(), // human-friendly ID like M1001, unique per gym
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  email: text("email"),
  gender: text("gender"),
  dob: date("dob"),
  goal: text("goal"),
  trainerId: uuid("trainer_id").references(() => users.id, { onDelete: "set null" }),
  stateCode: text("state_code"), // for IGST when the member is from another state
  notes: text("notes"),
  joinedOn: date("joined_on").notNull(),
  /** Secret part of the member's app link (/m/<token>). Regenerate to revoke. */
  portalToken: text("portal_token").notNull().default(sql`replace(gen_random_uuid()::text, '-', '')`),
  workoutPlan: text("workout_plan"),
  dietPlan: text("diet_plan"),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("members_org_code").on(t.orgId, t.code),
  uniqueIndex("members_portal_token").on(t.portalToken),
  index("members_org_phone").on(t.orgId, t.phone),
]);

export const memberships = pgTable("memberships", {
  id: id(),
  orgId: orgId(),
  memberId: uuid("member_id").notNull().references(() => members.id, { onDelete: "cascade" }),
  planId: uuid("plan_id").notNull().references(() => plans.id),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  pricePaise: integer("price_paise").notNull(),
  discountPaise: integer("discount_paise").notNull().default(0),
  status: membershipStatusEnum("status").notNull().default("active"),
  frozenOn: date("frozen_on"),
  imported: boolean("imported").notNull().default(false), // brought over from earlier records, billed before

  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [index("memberships_member").on(t.memberId), index("memberships_org_end").on(t.orgId, t.endDate)]);

// Gapless invoice numbers per gym per Indian financial year (April to March), as GST rules require.
export const invoiceCounters = pgTable("invoice_counters", {
  orgId: orgId(),
  fy: text("fy").notNull(), // e.g. "26-27"
  last: integer("last").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.orgId, t.fy] })]);

export const invoices = pgTable("invoices", {
  id: id(),
  orgId: orgId(),
  memberId: uuid("member_id").notNull().references(() => members.id, { onDelete: "restrict" }),
  membershipId: uuid("membership_id").references(() => memberships.id, { onDelete: "set null" }),
  number: text("number").notNull(),
  issuedOn: date("issued_on").notNull(),
  description: text("description").notNull(),
  sac: text("sac").notNull().default("999723"),
  kind: text("kind").notNull().default("tax"), // tax | opening (dues carried over on import, not a GST invoice)
  taxablePaise: integer("taxable_paise").notNull(),
  cgstPaise: integer("cgst_paise").notNull().default(0),
  sgstPaise: integer("sgst_paise").notNull().default(0),
  igstPaise: integer("igst_paise").notNull().default(0),
  totalPaise: integer("total_paise").notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("invoices_org_number").on(t.orgId, t.number), index("invoices_member").on(t.memberId)]);

export const payments = pgTable("payments", {
  id: id(),
  orgId: orgId(),
  invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  memberId: uuid("member_id").notNull().references(() => members.id, { onDelete: "cascade" }),
  amountPaise: integer("amount_paise").notNull(),
  mode: payModeEnum("mode").notNull(),
  reference: text("reference"),
  paidOn: date("paid_on").notNull(),
  receivedBy: uuid("received_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [index("payments_org_date").on(t.orgId, t.paidOn), index("payments_invoice").on(t.invoiceId), index("payments_member").on(t.memberId)]);

export const checkins = pgTable("checkins", {
  id: id(),
  orgId: orgId(),
  memberId: uuid("member_id").notNull().references(() => members.id, { onDelete: "cascade" }),
  day: date("day").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  method: text("method").notNull().default("desk"),
  byUser: uuid("by_user").references(() => users.id, { onDelete: "set null" }),
}, (t) => [uniqueIndex("checkins_member_day").on(t.memberId, t.day), index("checkins_org_day").on(t.orgId, t.day)]);

export const classes = pgTable("classes", {
  id: id(),
  orgId: orgId(),
  name: text("name").notNull(),
  trainerId: uuid("trainer_id").references(() => users.id, { onDelete: "set null" }),
  weekdays: integer("weekdays").array().notNull(), // 0 = Sunday
  startTime: time("start_time").notNull(),
  durationMin: integer("duration_min").notNull().default(60),
  capacity: integer("capacity").notNull().default(20),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [index("classes_org").on(t.orgId)]);

export const bookings = pgTable("bookings", {
  id: id(),
  orgId: orgId(),
  classId: uuid("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
  memberId: uuid("member_id").notNull().references(() => members.id, { onDelete: "cascade" }),
  day: date("day").notNull(),
  status: bookingStatusEnum("status").notNull().default("booked"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("bookings_unique").on(t.classId, t.memberId, t.day), index("bookings_class_day").on(t.classId, t.day), index("bookings_member_day").on(t.memberId, t.day)]);

export const leads = pgTable("leads", {
  id: id(),
  orgId: orgId(),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  source: text("source").notNull(),
  interestPlanId: uuid("interest_plan_id").references(() => plans.id, { onDelete: "set null" }),
  stage: leadStageEnum("stage").notNull().default("new"),
  followUpOn: date("follow_up_on"),
  notes: text("notes"),
  convertedMemberId: uuid("converted_member_id").references(() => members.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [index("leads_org_stage").on(t.orgId, t.stage)]);

export const auditLog = pgTable("audit_log", {
  id: id(),
  orgId: orgId(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  entityId: uuid("entity_id"),
  data: jsonb("data"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("audit_org_at").on(t.orgId, t.at)]);

// ---------------------------------------------------------------------------
// Platform (Super Admin) side: the company that sells Gym Desk to gyms.
// ---------------------------------------------------------------------------

export const billingCycleEnum = pgEnum("billing_cycle", ["monthly", "annual"]);

/** What gyms pay for Gym Desk. memberLimit/staffLimit null = unlimited. */
export const saasPlans = pgTable("saas_plans", {
  id: id(),
  name: text("name").notNull(),
  monthPaise: integer("month_paise").notNull(),
  /** Annual price; defaults to 10 months (2 months free) when null. */
  yearPaise: integer("year_paise"),
  memberLimit: integer("member_limit"),
  staffLimit: integer("staff_limit"),
  features: text("features").array().notNull().default([]),
  isDefault: boolean("is_default").notNull().default(false),
  active: boolean("active").notNull().default(true),
  sort: smallint("sort").notNull().default(0),
  createdAt: createdAt(),
});

/** One row: the platform's own details for invoices to gyms, and trial rules. */
export const platformSettings = pgTable("platform_settings", {
  id: smallint("id").primaryKey().default(1),
  name: text("name").notNull().default("Gym Desk"),
  gstin: text("gstin"),
  stateCode: text("state_code"),
  address: text("address"),
  supportPhone: text("support_phone"),
  supportEmail: text("support_email"),
  trialDays: smallint("trial_days").notNull().default(14),
  graceDays: smallint("grace_days").notNull().default(7),
});

export const platformAdmins = pgTable("platform_admins", {
  id: id(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  passwordHash: text("password_hash").notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("platform_admins_email").on(t.email)]);

export const adminSessions = pgTable("admin_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  adminId: uuid("admin_id").notNull().references(() => platformAdmins.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

export const saasCounters = pgTable("saas_counters", {
  fy: text("fy").primaryKey(),
  last: integer("last").notNull().default(0),
});

/** Invoices the platform raises to gyms for their subscription. */
export const saasInvoices = pgTable("saas_invoices", {
  id: id(),
  orgId: orgId(),
  planId: uuid("plan_id").references(() => saasPlans.id, { onDelete: "set null" }),
  number: text("number").notNull(),
  issuedOn: date("issued_on").notNull(),
  periodStart: date("period_start").notNull(),
  periodEnd: date("period_end").notNull(),
  description: text("description").notNull(),
  taxablePaise: integer("taxable_paise").notNull(),
  cgstPaise: integer("cgst_paise").notNull().default(0),
  sgstPaise: integer("sgst_paise").notNull().default(0),
  igstPaise: integer("igst_paise").notNull().default(0),
  totalPaise: integer("total_paise").notNull(),
  mode: text("mode").notNull(),
  reference: text("reference"),
  recordedBy: uuid("recorded_by").references(() => platformAdmins.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("saas_invoices_number").on(t.number), index("saas_invoices_org").on(t.orgId)]);

export const adminAudit = pgTable("admin_audit", {
  id: id(),
  adminId: uuid("admin_id").references(() => platformAdmins.id, { onDelete: "set null" }),
  orgId: uuid("org_id").references(() => orgs.id, { onDelete: "cascade" }),
  action: text("action").notNull(),
  data: jsonb("data"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("admin_audit_org").on(t.orgId, t.at)]);

// Every automatic WhatsApp message: sent through the WhatsApp Business API when the platform has it
// connected, otherwise queued for the desk to send with one tap. dedupeKey stops repeats.
export const messages = pgTable("messages", {
  id: id(),
  orgId: orgId(),
  memberId: uuid("member_id").references(() => members.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // renewal | expired | report
  dedupeKey: text("dedupe_key").notNull(),
  toName: text("to_name").notNull(),
  toPhone: text("to_phone").notNull(),
  body: text("body").notNull(),
  params: jsonb("params").$type<string[]>().notNull().default([]), // template values, in order
  status: text("status").notNull().default("queued"), // queued | sent | failed | skipped
  channel: text("channel").notNull().default("manual"), // api | manual
  providerId: text("provider_id"),
  error: text("error"),
  forDay: date("for_day").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("messages_org_key").on(t.orgId, t.dedupeKey), index("messages_org_status").on(t.orgId, t.status, t.forDay)]);

// A member says they paid by UPI from the member app; the desk checks the bank and confirms.
export const payClaims = pgTable("pay_claims", {
  id: id(),
  orgId: orgId(),
  memberId: uuid("member_id").notNull().references(() => members.id, { onDelete: "cascade" }),
  amountPaise: integer("amount_paise").notNull(),
  utr: text("utr").notNull(), // the 12-digit UPI reference from the member's app
  planId: uuid("plan_id").references(() => plans.id, { onDelete: "set null" }), // set when paying for a renewal
  status: text("status").notNull().default("pending"), // pending | confirmed | rejected
  decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index("pay_claims_org_status").on(t.orgId, t.status), uniqueIndex("pay_claims_org_utr").on(t.orgId, t.utr)]);

export const measurements = pgTable("measurements", {
  id: id(),
  orgId: orgId(),
  memberId: uuid("member_id").notNull().references(() => members.id, { onDelete: "cascade" }),
  day: date("day").notNull(),
  weightG: integer("weight_g"), // grams, shown as kg with one decimal
  bodyFatX10: integer("body_fat_x10"), // tenths of a percent
  chestMm: integer("chest_mm"), waistMm: integer("waist_mm"), hipsMm: integer("hips_mm"), armsMm: integer("arms_mm"), thighsMm: integer("thighs_mm"),
  notes: text("notes"),
  byUser: uuid("by_user").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [index("measurements_member_day").on(t.memberId, t.day)]);

/** Reusable workout and diet plans a trainer can hand out. */
export const planTemplates = pgTable("plan_templates", {
  id: id(),
  orgId: orgId(),
  kind: text("kind").notNull(), // workout | diet
  name: text("name").notNull(),
  body: text("body").notNull(),
  createdAt: createdAt(),
}, (t) => [index("plan_templates_org").on(t.orgId, t.kind)]);

export const expenses = pgTable("expenses", {
  id: id(),
  orgId: orgId(),
  day: date("day").notNull(),
  category: text("category").notNull(),
  amountPaise: integer("amount_paise").notNull(),
  mode: payModeEnum("mode").notNull().default("cash"),
  note: text("note"),
  byUser: uuid("by_user").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [index("expenses_org_day").on(t.orgId, t.day)]);
